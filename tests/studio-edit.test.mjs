// Montagem de verdade com ffmpeg (clipes sintéticos, poucos segundos): emenda, transições, trilha e volume final.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assemblePlan, extractBestLastFrame, probe, run } from '../tools/studio/edit.mjs'

const dir = mkdtempSync(join(tmpdir(), 'vm-edit-'))
let ffmpeg = true
try {
  await run(['-version'])
} catch {
  ffmpeg = false
}
const skip = ffmpeg ? false : 'ffmpeg não encontrado'

async function info(file) {
  let log = ''
  try {
    await run(['-i', file])
  } catch (e) {
    log = e.full ?? ''
  }
  const m = log.match(/Video:.*?, (\d{2,5})x(\d{2,5})/)
  return { width: m ? +m[1] : 0, height: m ? +m[2] : 0, hasAudio: /Audio:/.test(log) }
}

async function clip(name, color, seconds, { audio = true } = {}) {
  const file = join(dir, name)
  const args = ['-f', 'lavfi', '-i', `color=c=${color}:s=640x360:r=24:d=${seconds},drawbox=x='mod(t*120,600)':y=150:w=40:h=40:color=white:t=fill`]
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-shortest')
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac'] : []), file)
  await run(args)
  return file
}

test('último quadro nítido: escolhe um quadro do fim e diz em que segundo ele está', { skip }, async () => {
  const c = await clip('a.mp4', 'blue', 4)
  const r = await extractBestLastFrame(c, join(dir, 'last.png'))
  assert.ok(r.at > 3.3 && r.at < 4, `quadro em ${r.at}s`)
  assert.ok(Math.abs(r.duration - 4) < 0.1)
  const { width } = await info(r.file)
  assert.equal(width, 640)
})

test('montagem: cartão, fade, dissolver, corte, trilha com ducking e volume padrão do YouTube', { skip, timeout: 120_000 }, async () => {
  const card = join(dir, 'card.png')
  await run(['-f', 'lavfi', '-i', 'color=c=black:s=1280x720', '-frames:v', '1', card])
  const music = join(dir, 'm.mp3')
  await run(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=20', '-c:a', 'libmp3lame', music])
  const a = await clip('c1.mp4', 'green', 4)
  const b = await clip('c2.mp4', 'orange', 4, { audio: false }) // clipe mudo também entra (vira silêncio)
  const c = await clip('c3.mp4', 'red', 4)
  const out = join(dir, 'out.mp4')
  const r = await assemblePlan(
    [
      { image: card, seconds: 2 },
      { file: a, transition: 'fade', tsec: 0.8 },
      { file: b, from: 1, transition: 'dissolve', tsec: 0.6 },
      { file: c, to: 3, transition: 'cut' },
    ],
    out,
    { music, musicVolume: 0.3, fade: 0.5 },
  )
  // 2 + 4 - 0,8 + 3 - 0,6 + 3 = 10,6 s (±1 quadro)
  assert.ok(Math.abs(r.duration - 10.6) < 0.15, `duração ${r.duration}`)
  assert.equal(r.spans.length, 4)
  assert.ok(Math.abs(r.spans[1].start - 1.2) < 0.1, 'o fade começa 0,8 s antes do fim do cartão')
  const v = await info(out)
  assert.equal(v.width, 1280)
  assert.equal(v.height, 720)
  assert.equal(v.hasAudio, true)
  assert.ok(Math.abs((await probe(out)).duration - r.duration) < 0.15)
  // loudness integrada perto de -14 LUFS (padrão de YouTube/streaming)
  const log = await run(['-i', out, '-af', 'ebur128', '-f', 'null', '-'])
  const I = Number(log.match(/Integrated loudness:\s*\n\s*I:\s+(-?[\d.]+) LUFS/)?.[1])
  assert.ok(Math.abs(I + 14) < 1.5, `loudness ${I} LUFS`)
})
