// Montagem com ffmpeg (embutido via ffmpeg-static; usa o do sistema se não houver).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let FFMPEG = 'ffmpeg'
try {
  const p = require('ffmpeg-static')
  if (p && existsSync(p)) FFMPEG = p
} catch {
  /* usa o ffmpeg do sistema */
}

export function run(args) {
  return new Promise((resolve, reject) => {
    const ps = spawn(FFMPEG, ['-hide_banner', '-y', ...args], { windowsHide: true })
    let err = ''
    ps.stderr.on('data', (d) => (err += d))
    ps.on('error', (e) => reject(new Error(`Não consegui rodar o ffmpeg: ${e.message}`)))
    ps.on('close', (code) => {
      if (code === 0) return resolve(err)
      const e = new Error(`ffmpeg falhou: ${err.split('\n').slice(-8).join('\n')}`)
      e.full = err
      reject(e)
    })
  })
}

/** Lê duração (s) e se tem áudio, a partir do texto que o ffmpeg imprime. */
export async function probe(file) {
  let info = ''
  try {
    await run(['-i', file])
  } catch (e) {
    info = e.full ?? String(e.message)
  }
  const m = info.match(/Duration: (\d+):(\d+):(\d+\.\d+)/)
  return { duration: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0, hasAudio: /Audio:/.test(info) }
}

export async function extractLastFrame(video, out) {
  mkdirSync(dirname(out), { recursive: true })
  await run(['-sseof', '-0.2', '-i', video, '-frames:v', '1', '-update', '1', '-q:v', '2', out])
  return out
}

const sizeFor = (aspect, res) => {
  const h = { '480p': 480, '720p': 720, '1080p': 1080 }[res] || 720
  const [a, b] = aspect.split(':').map(Number)
  const w = Math.round((h * a) / b / 2) * 2
  return [w, Math.round(h / 2) * 2]
}

/** Deixa um clipe com formato padrão (tamanho, fps, áudio estéreo 48k) para poder juntar sem erro. */
async function normalize(src, dst, w, h, { from, to } = {}) {
  const { hasAudio } = await probe(src)
  const trim = from != null && to != null ? ['-ss', String(from), '-to', String(to)] : []
  const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p`
  const args = [...trim, '-i', src]
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo')
  args.push('-vf', vf, '-map', '0:v:0', '-map', hasAudio ? '0:a:0' : '1:a:0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-shortest', dst)
  if (hasAudio) args.splice(args.indexOf('-shortest'), 1)
  await run(args)
}

async function normalizeImage(img, dst, w, h, seconds) {
  const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p`
  await run(['-loop', '1', '-framerate', '24', '-t', String(seconds), '-i', img, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', vf, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-t', String(seconds), dst])
}

/**
 * Monta a linha do tempo. items: [{ file | image+seconds, from?, to?, transition?: 'cut'|'fade'|'dissolve', tsec? }]
 * (transition = como ESTE item entra depois do anterior). opts: { aspect, resolution, fade, music, musicVolume }
 */
export async function assemblePlan(items, out, { aspect = '16:9', resolution = '720p', fade = 0.6, music, musicVolume = 0.25 } = {}) {
  const work = join(dirname(out), '.work')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    const [w, h] = sizeFor(aspect, resolution)
    const parts = []
    for (let i = 0; i < items.length; i++) {
      const dst = join(work, `p${String(i).padStart(3, '0')}.mp4`)
      if (items[i].image) await normalizeImage(items[i].image, dst, w, h, items[i].seconds ?? 3)
      else await normalize(items[i].file, dst, w, h, items[i])
      parts.push({ file: dst, d: (await probe(dst)).duration })
    }
    const args = parts.flatMap((p) => ['-i', p.file])
    const g = []
    // iguala base de tempo/formato de todas as entradas (o xfade exige)
    parts.forEach((_, i) => {
      g.push(`[${i}:v]settb=AVTB,fps=24,format=yuv420p[iv${i}]`)
      g.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[ia${i}]`)
    })
    let T = parts[0].d
    let v = '[iv0]'
    let a = '[ia0]'
    for (let i = 1; i < parts.length; i++) {
      const it = items[i]
      const ts = Math.max(0, Math.min(Number(it.tsec) || 0.6, parts[i].d * 0.5, parts[i - 1].d * 0.5, T * 0.5))
      const nv = `[v${i}]`
      const na = `[a${i}]`
      if ((it.transition === 'fade' || it.transition === 'dissolve') && ts >= 0.1) {
        g.push(`${v}[iv${i}]xfade=transition=${it.transition === 'dissolve' ? 'dissolve' : 'fade'}:duration=${ts.toFixed(2)}:offset=${(T - ts).toFixed(2)}${nv}`)
        g.push(`${a}[ia${i}]acrossfade=d=${ts.toFixed(2)}${na}`)
        T += parts[i].d - ts
      } else {
        g.push(`${v}${a}[iv${i}][ia${i}]concat=n=2:v=1:a=1[cv${i}]${na}`)
        g.push(`[cv${i}]settb=AVTB,fps=24${nv}`)
        T += parts[i].d
      }
      v = nv
      a = na
    }
    const dur = T
    const vf = fade > 0 ? `fade=t=in:d=${fade},fade=t=out:st=${Math.max(0, dur - fade).toFixed(2)}:d=${fade}` : 'null'
    const af = fade > 0 ? `afade=t=in:d=${fade},afade=t=out:st=${Math.max(0, dur - fade).toFixed(2)}:d=${fade}` : 'anull'
    g.push(`${v}${vf}[vout]`)
    if (music) {
      args.push('-stream_loop', '-1', '-i', music)
      g.push(`[${parts.length}:a]volume=${musicVolume}[m]`, `${a}[m]amix=inputs=2:duration=first:dropout_transition=0,${af}[aout]`)
    } else g.push(`${a}${af}[aout]`)
    args.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out)
    await run(args)
    return { duration: (await probe(out)).duration }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Junta clipes só com cortes secos (usado no trailer). segments: [{file, from?, to?}] */
export const assemble = (segments, out, opts) => assemblePlan(segments.map((s) => ({ ...s, transition: 'cut' })), out, opts)

/** Capa 1280x720 JPG (corta para 16:9 se precisar). */
export async function toThumbnail(src, out) {
  await run(['-i', src, '-vf', 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720', '-frames:v', '1', '-q:v', '2', out])
}
