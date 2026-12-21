// Montagem com ffmpeg (embutido via ffmpeg-static; usa o do sistema se não houver).
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { filmFilter, lookFilter, matchScene, prepareFonts, writeCaptions, writeCard, writeThumbTitle } from './finish.mjs'

const require = createRequire(import.meta.url)
let FFMPEG = 'ffmpeg'
try {
  const p = require('ffmpeg-static')
  if (p && existsSync(p)) FFMPEG = p
} catch {
  /* usa o ffmpeg do sistema */
}

// O grão custa caro para comprimir: o preset mais leve compensa o tempo da película com a mesma qualidade.
const encoder = (film) => ['-c:v', 'libx264', '-preset', film ? 'veryfast' : 'fast', '-crf', film ? '19' : '18']

export function run(args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const ps = spawn(FFMPEG, ['-hide_banner', '-y', ...args], { windowsHide: true, cwd })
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

/**
 * Extrai o quadro final mais NÍTIDO dos últimos ~0,6 s (o último quadro de vídeo de IA costuma vir borrado de
 * movimento, e ele vira o primeiro quadro do próximo bloco). Devolve { at } = segundo do quadro escolhido, usado
 * na montagem para cortar o bloco exatamente ali (emenda sem pulo). Se o filtro não existir, cai no método antigo.
 */
export async function extractBestLastFrame(video, out, { window = 0.6 } = {}) {
  mkdirSync(dirname(out), { recursive: true })
  const { duration } = await probe(video)
  try {
    if (!(duration > window + 0.2)) throw new Error('curto')
    const seek = Math.max(0, duration - window)
    const log = await run(['-ss', seek.toFixed(3), '-i', video, '-vf', 'blurdetect=block_width=32:block_height=32,metadata=mode=print:key=lavfi.blur', '-f', 'null', '-'])
    const frames = []
    let cur = null
    for (const line of log.split('\n')) {
      const t = line.match(/pts_time:([\d.]+)/)
      if (t) cur = { t: seek + Number(t[1]) }
      const b = line.match(/lavfi\.blur=([\d.]+)/)
      if (b && cur) frames.push({ ...cur, blur: Number(b[1]) })
    }
    if (frames.length < 2) throw new Error('sem medida')
    // o mais nítido, mas preferindo o mais perto do fim (empate técnico = 15% de folga)
    const best = Math.min(...frames.map((f) => f.blur))
    const pick = frames.filter((f) => f.blur <= best * 1.15 + 1e-6).pop()
    const at = Math.max(0, Math.min(duration - 1 / 24, pick.t))
    // arredonda PARA BAIXO: o -ss pega o primeiro quadro a partir do tempo dado, e arredondar para cima pularia este
    await run(['-ss', (Math.floor(at * 1000) / 1000).toFixed(3), '-i', video, '-frames:v', '1', '-q:v', '2', out])
    return { file: out, at: Math.round(at * 1000) / 1000, duration }
  } catch {
    await extractLastFrame(video, out)
    return { file: out, at: Math.max(0, Math.round((duration - 0.2) * 1000) / 1000), duration }
  }
}

const sizeFor = (aspect, res) => {
  const h = { '480p': 480, '720p': 720, '1080p': 1080 }[res] || 720
  const [a, b] = aspect.split(':').map(Number)
  const w = Math.round((h * a) / b / 2) * 2
  return [w, Math.round(h / 2) * 2]
}

const scaleTo = (w, h) => `scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p`

/** Deixa um clipe com formato padrão (tamanho, fps, áudio estéreo 48k) para poder juntar sem erro. */
async function normalize(src, dst, w, h, { from, to } = {}, color = '') {
  const { hasAudio } = await probe(src)
  // Antes o corte só valia com início E fim preenchidos ("de 2 s até o fim" era ignorado).
  const trim = []
  if (Number(from) > 0) trim.push('-ss', String(from))
  if (to != null && Number.isFinite(Number(to))) trim.push('-to', String(to))
  const args = [...trim, '-i', src]
  if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo')
  args.push('-vf', scaleTo(w, h) + (color ? `,${color}` : ''), '-map', '0:v:0', '-map', hasAudio ? '0:a:0' : '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '13', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2')
  if (!hasAudio) args.push('-shortest')
  args.push(dst)
  await run(args)
}

async function normalizeImage(img, dst, w, h, seconds) {
  await run(['-loop', '1', '-framerate', '24', '-t', String(seconds), '-i', img, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', scaleTo(w, h), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '13', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-t', String(seconds), dst])
}

/** Cartela com texto, em fundo quase preto. */
async function cardClip(card, dst, w, h, seconds, work, name) {
  const filter = writeCard(work, name, card, w, h, seconds)
  await run(['-f', 'lavfi', '-i', `color=c=0x0a0b0c:s=${w}x${h}:r=24:d=${seconds}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', `${filter},format=yuv420p`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '13', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-t', String(seconds), dst], { cwd: work })
}

/** Brilho e cor médios de um trecho (2 quadros por segundo, em miniatura: leva uma fração de segundo). */
async function colorStats(file, { from, to } = {}) {
  const trim = [...(Number(from) > 0 ? ['-ss', String(from)] : []), ...(to != null ? ['-to', String(to)] : [])]
  const log = await run([...trim, '-i', file, '-an', '-vf', 'fps=2,scale=160:-2,format=yuv420p,signalstats,metadata=mode=print', '-f', 'null', '-'])
  const mean = (k) => {
    const v = [...log.matchAll(new RegExp(`signalstats\\.${k}=([\\d.]+)`, 'g'))].map((m) => Number(m[1]))
    return v.length ? v.reduce((a, x) => a + x, 0) / v.length : NaN
  }
  const s = { y: mean('YAVG'), u: mean('UAVG'), v: mean('VAVG') }
  return Object.values(s).every(Number.isFinite) ? s : null
}

/** Miniaturas para o supervisor: três quadros do clipe depois das imagens de comparação. Devolve [{ label, file }]. */
export async function sampleFrames(video, images, dir, seconds) {
  mkdirSync(dir, { recursive: true })
  const tag = `sup-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const jobs = [
    ...images.map((x) => ({ label: x.label, args: ['-i', x.src] })),
    ...[0.08, 0.5, 0.92].map((f, i) => ({ label: `CLIPE quadro ${i + 1} de 3`, args: ['-ss', (seconds * f).toFixed(2), '-i', video] })),
  ]
  const out = jobs.map((x, i) => ({ label: x.label, file: join(dir, `${tag}-${i}.jpg`) }))
  try {
    await Promise.all(jobs.map((x, i) => run([...x.args, '-vf', 'scale=512:512:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '4', out[i].file])))
  } catch (e) {
    for (const x of out) rmSync(x.file, { force: true })
    throw e
  }
  return out
}

/** Escreve o título na thumbnail (base 1280x720). */
export async function thumbTitle(base, out, text) {
  if (!text.trim()) return copyFileSync(base, out)
  const work = join(dirname(out), '.thumb')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    prepareFonts(work)
    await run(['-i', resolve(base), '-vf', writeThumbTitle(work, 't.ass', text), '-frames:v', '1', '-q:v', '2', resolve(out)], { cwd: work })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// Nomes de transição do plano -> efeito do ffmpeg (xfade).
// Antes: "dissolve" usava o xfade "dissolve", que é um chuvisco de pixels (parece defeito), e "fade" era uma fusão.
// Agora segue o vocabulário de edição: dissolver = fusão cruzada; fade = mergulho no preto.
export const XFADE = { dissolve: 'fade', fade: 'fadeblack' }

/** Normaliza o volume final para o padrão do YouTube (-14 LUFS, pico -1,5 dB) em duas passadas (sem "bombear"). */
export async function loudnessNormalize(src, dst, { I = -14, TP = -1.5, LRA = 11 } = {}) {
  const log = await run(['-i', src, '-vn', '-af', `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:print_format=json`, '-f', 'null', '-'])
  const m = log.match(/\{[^{}]*"input_i"[^{}]*\}/)
  const j = m ? JSON.parse(m[0]) : null
  const ok = j && [j.input_i, j.input_tp, j.input_lra, j.input_thresh, j.target_offset].every((x) => Number.isFinite(Number(x))) && Number(j.input_i) > -60
  if (!ok) return false // silêncio (ou medida estranha): deixa como está
  const af = `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`
  await run(['-i', src, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-af', af, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', dst])
  return true
}

/** Encaixa cada narração no seu plano, meio segundo depois do corte, sem nunca uma falar por cima da outra. */
export function placeNarration(list, spans, total) {
  let free = 0
  const out = []
  for (const n of [...list].sort((a, b) => a.item - b.item)) {
    if (!spans[n.item]) continue
    const at = Math.max(spans[n.item].start + 0.4, free)
    if (at >= total) continue
    out.push({ ...n, at })
    free = at + n.seconds + 0.25
  }
  return out
}

/**
 * Monta a linha do tempo. items: [{ file | image+seconds | card+seconds, group? (cena), seam?, from?, to?, transition?: 'cut'|'fade'|'dissolve', tsec? }]
 * (transition = como ESTE item entra depois do anterior). opts: { aspect, resolution, fade, music, musicVolume, loudness, look, matchColor,
 * captions(spans) -> [{a,b,t}] gravadas na imagem, narration: [{ file, item, seconds }] }
 * Devolve { duration, spans: [{start, end}] } (onde cada item caiu no filme, usado nas legendas).
 * Áudio: a trilha (se houver) abaixa sozinha quando há som/fala nos blocos (ducking) e o volume final é normalizado.
 */
export async function assemblePlan(items, out, { aspect = '16:9', resolution = '720p', fade = 0.6, music, musicVolume = 0.25, loudness = true, look, matchColor = false, captions, narration = [] } = {}) {
  const work = resolve(dirname(out), '.work')
  const notes = []
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    const [w, h] = sizeFor(aspect, resolution)
    prepareFonts(work)
    let colors = []
    if (matchColor) {
      const stats = await Promise.all(items.map((x) => (x.file && x.group ? colorStats(x.file, x).catch(() => null) : null)))
      colors = matchScene(stats, items.map((x) => x.group ?? ''), items.map((x) => !!x.seam))
    }
    // três trechos por vez: aproveita os núcleos sem travar o computador
    const parts = []
    const queue = items.map((_, i) => i)
    const worker = async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        const dst = join(work, `p${String(i).padStart(3, '0')}.mp4`)
        const it = items[i]
        if (it.card) await cardClip(it.card, dst, w, h, it.seconds ?? 3, work, `card${i}.ass`)
        else if (it.image) await normalizeImage(it.image, dst, w, h, it.seconds ?? 3)
        else await normalize(it.file, dst, w, h, it, colors[i])
        parts[i] = { file: dst, d: (await probe(dst)).duration }
      }
    }
    const done = await Promise.allSettled([worker(), worker(), worker()]) // espera todos: a pasta de trabalho é apagada no fim
    const failed = done.find((x) => x.status === 'rejected')
    if (failed) throw failed.reason
    const args = parts.flatMap((p) => ['-i', p.file])
    const g = []
    // iguala base de tempo/formato de todas as entradas (o xfade exige)
    parts.forEach((_, i) => {
      g.push(`[${i}:v]settb=AVTB,fps=24,format=yuv420p[iv${i}]`)
      g.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d=0.015,afade=t=out:st=${Math.max(0, parts[i].d - 0.015).toFixed(3)}:d=0.015[ia${i}]`) // 15 ms: tira o estalo do corte
    })
    let T = parts[0].d
    const spans = [{ start: 0, end: parts[0].d }]
    let v = '[iv0]'
    let a = '[ia0]'
    for (let i = 1; i < parts.length; i++) {
      const it = items[i]
      const ts = Math.max(0, Math.min(Number(it.tsec) || 0.6, parts[i].d * 0.5, parts[i - 1].d * 0.5, T * 0.5))
      const nv = `[v${i}]`
      const na = `[a${i}]`
      const fx = XFADE[it.transition]
      if (fx && ts >= 0.1) {
        g.push(`${v}[iv${i}]xfade=transition=${fx}:duration=${ts.toFixed(3)}:offset=${(T - ts).toFixed(3)}${nv}`)
        g.push(`${a}[ia${i}]acrossfade=d=${ts.toFixed(3)}${na}`)
        spans.push({ start: T - ts, end: T - ts + parts[i].d })
        T += parts[i].d - ts
      } else {
        g.push(`${v}${a}[iv${i}][ia${i}]concat=n=2:v=1:a=1[cv${i}]${na}`)
        g.push(`[cv${i}]settb=AVTB,fps=24${nv}`)
        spans.push({ start: T, end: T + parts[i].d })
        T += parts[i].d
      }
      v = nv
      a = na
    }
    const dur = T
    const finish = [lookFilter(look, w, h)]
    const cues = captions?.(spans) ?? []
    if (cues.length) finish.push(writeCaptions(work, 'legendas.ass', cues, w, h, !!look?.letterbox))
    const pre = finish.filter(Boolean).map((x) => `${x},`).join('')
    const vf = fade > 0 ? `fade=t=in:d=${fade},fade=t=out:st=${Math.max(0, dur - fade).toFixed(3)}:d=${fade}` : 'null'
    const af = fade > 0 ? `afade=t=in:d=${fade},afade=t=out:st=${Math.max(0, dur - fade).toFixed(3)}:d=${fade}` : 'anull'
    g.push(`${v}${pre}${vf},format=yuv420p[vout]`)
    let inputs = parts.length
    const voices = placeNarration(narration, spans, dur)
    if (voices.length) {
      for (const n of voices) args.push('-i', resolve(n.file))
      voices.forEach((n, i) => g.push(`[${inputs + i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,loudnorm=I=-16:TP=-2,aresample=48000,adelay=${Math.round(n.at * 1000)}:all=1[n${i}]`))
      g.push(`${voices.map((_, i) => `[n${i}]`).join('')}amix=inputs=${voices.length}:duration=longest:normalize=0,apad,atrim=0:${dur.toFixed(3)},asplit=2[narr][nsc]`)
      // o som do plano abaixa enquanto o narrador fala
      g.push(`${a}[nsc]sidechaincompress=threshold=0.02:ratio=4:attack=30:release=400[bed]`)
      g.push(`[bed][narr]amix=inputs=2:duration=first:normalize=0[voiced]`)
      inputs += voices.length
      a = '[voiced]'
      const late = voices.filter((n) => n.at + n.seconds > dur)
      if (late.length) notes.push('A última narração passa do fim do filme e foi cortada. Encurte o texto.')
    }
    if (music) {
      args.push('-stream_loop', '-1', '-i', resolve(music))
      const vol = Math.max(0, Math.min(1, Number(musicVolume) || 0.25))
      g.push(`${a}asplit=2[amain][asc]`)
      g.push(`[${inputs}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${vol.toFixed(3)}[mus]`)
      // a trilha abaixa sozinha quando os blocos têm fala/som (sidechain), e o volume dos blocos não cai pela metade
      g.push(`[mus][asc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=450[mduck]`)
      g.push(`[amain][mduck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,${af}[aout]`)
    } else g.push(`${a}${af}[aout]`)
    const raw = loudness ? join(work, 'montagem.mp4') : out
    args.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', '[aout]', ...encoder(!!look?.film), '-pix_fmt', 'yuv420p', '-r', '24', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', resolve(raw))
    await run(args, { cwd: work })
    if (loudness) {
      let done = false
      try {
        done = await loudnessNormalize(raw, out)
      } catch {
        done = false
      }
      if (!done) copyFileSync(raw, out)
    }
    return { duration: (await probe(out)).duration, spans, notes }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * Acabamento de cinema num vídeo que já está pronto: amplia até 1080p (nunca diminui) e aplica a película.
 * O som passa sem mudar. O original não é tocado.
 */
export async function finishVideo(src, out) {
  // o tamanho sai de um quadro decodificado: vídeo de celular em pé guarda a rotação à parte
  const still = `${out}.jpg`
  let w, h
  try {
    await run(['-i', src, '-frames:v', '1', '-update', '1', still])
    ;[w, h] = jpegSize(readFileSync(still))
  } finally {
    rmSync(still, { force: true })
  }
  const k = Math.max(1, 1080 / Math.min(w, h))
  const [W, H] = [w, h].map((x) => Math.round((x * k) / 2) * 2)
  const graph = `[0:v:0]scale=${W}:${H}:flags=lanczos,setsar=1,${filmFilter(W, H)},format=yuv420p[v]`
  try {
    await run(['-i', src, '-filter_complex', graph, '-map', '[v]', '-map', '0:a:0?', ...encoder(true), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
  } catch (e) {
    rmSync(out, { force: true })
    throw e
  }
  return { width: W, height: H, duration: (await probe(out)).duration }
}

function jpegSize(buf) {
  for (let i = 2; i < buf.length - 9; i += 2 + buf.readUInt16BE(i + 2))
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xc2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]
  throw new Error('Não consegui ler o tamanho do vídeo.')
}

/** Junta clipes só com cortes secos (usado no trailer). segments: [{file, from?, to?}] */
export const assemble = (segments, out, opts) => assemblePlan(segments.map((s) => ({ ...s, transition: s.transition ?? 'cut' })), out, opts)

/** Capa 1280x720 JPG (corta para 16:9 se precisar). */
export async function toThumbnail(src, out) {
  await run(['-i', src, '-vf', 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720', '-frames:v', '1', '-q:v', '2', out])
}
