// Regras novas da 1.0: envio que nunca daria certo é barrado antes de reservar, voz e quadro no pedido, som e cor.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const core = await import('../tools/lib/core.mjs')
const { readLedger } = await import('../tools/lib/spend.mjs')
const c = await import('../tools/studio/continuity.mjs')
const { planShot, sceneAnchor } = await import('../tools/studio/runner.mjs')
const { findModel } = await import('../tools/studio/videoModels.mjs')
const { audioExt, parseAudio, wavFrom } = await import('../tools/studio/sound.mjs')
const { matchScene, lookFilter } = await import('../tools/studio/finish.mjs')
const { placeNarration } = await import('../tools/studio/edit.mjs')
const { reviewData, cleanStory } = await import('../tools/studio/director.mjs')

const png = join(dir, 'a.png')
const mp4 = join(dir, 'a.mp4')
writeFileSync(png, 'x')
writeFileSync(mp4, 'x')

test('vídeo do computador e quadro + referências são recusados antes de reservar dinheiro', async () => {
  await assert.rejects(core.startGeneration({ prompt: 'x', references: [{ path: mp4, kind: 'video' }] }), /link https/)
  await assert.rejects(core.startGeneration({ prompt: 'x', firstFrame: png, references: [png] }), /não combina/)
  assert.deepEqual(readLedger(), [])
  const ok = core.buildRequest({ prompt: 'x', references: ['https://x.test/v.mp4', png] })
  assert.deepEqual(ok.input_references.map((r) => r.type), ['video_url', 'image_url'])
})

test('402 explica a causa certa: saldo, limite da chave ou pedidos em andamento', async () => {
  const res = (source) => new Response(JSON.stringify({ error: { message: 'x', metadata: { limit_source: source } } }), { status: 402, headers: { 'retry-after': '30' } })
  assert.match((await core.apiError(res('openrouter_in_flight_budget'))).message, /Espere 30 s/)
  assert.match((await core.apiError(res('openrouter_key_limit'))).message, /limite de gasto desta chave/)
  assert.match((await core.apiError(res('openrouter_credits'))).message, /Saldo insuficiente/)
})

test('saldo: usa o limite da chave quando /credits não responde e bloqueia só com saldo conhecido', async (t) => {
  let remaining = 0.76
  t.mock.method(globalThis, 'fetch', async (url) => (String(url).endsWith('/key') ? Response.json({ data: { limit_remaining: remaining } }) : new Response('{}', { status: 403 })))
  assert.deepEqual(await core.getBalance(true), { usd: 0.76, source: 'key' })
  await assert.rejects(core.assertBalance(1), /ainda pode gastar \$0\.76/)
  await core.assertBalance(0.5)
  remaining = null
  assert.equal((await core.getBalance(true)).usd, null)
  await core.assertBalance(100)
})

const refs = [
  { code: 'TEO', kind: 'character', name: 'Teo', lock: 'A tall man in a red coat', voice: 'low, tired male voice', image: 'assets/teo.png', voiceSample: 'assets/teo.wav' },
  { code: 'CASA', kind: 'location', name: 'Casa', lock: 'A small wooden house', image: 'assets/casa.png' },
]
const shot = (x) => ({ id: x.id, title: x.id, scene: 'Sala', duration: 6, refs: ['TEO', 'CASA'], frameMode: 'none', prompt: 'Shot 1 [0-6s] [[TEO]] looks at the door of [[CASA]], slow push in, 50mm, warm lamp light, dust in the air.', audio: true, dialogue: '', status: 'todo', ...x })
const project = (...shots) => ({ refs, shots, style: { look: 'warm 35mm film' }, budget: { audio: true }, idea: { language: 'pt-BR', targetSeconds: 12, aspect: '16:9' } })
const wan = findModel('alibaba/happywan')

test('quadro composto com fala vira guiado: quadro é a Image 1 e rosto e voz vão juntos', () => {
  const p = project(shot({ id: 'a', frameMode: 'start_image', startFrame: 'frames/a.png', dialogue: 'TEO: Quem está aí?' }))
  const plan = planShot(p, p.shots[0], wan)
  assert.equal(plan.guided, true)
  assert.deepEqual(plan.references.map((r) => r.rel), ['frames/a.png', 'assets/teo.png', 'assets/casa.png', 'assets/teo.wav'])
  assert.match(plan.prompt, /^Use Image 1 as the exact opening frame/)
  assert.match(plan.prompt, /Image 2 is Teo/)
  assert.match(plan.prompt, /Teo speaks with the exact voice from Audio 1/)
  assert.match(plan.prompt, /Teo says in Brazilian Portuguese: "Quem está aí\?"/)
  p.shots[0].firstMode = 'exact'
  const exact = planShot(p, p.shots[0], wan)
  assert.equal(exact.guided, false)
  assert.deepEqual(exact.references, [], 'a Alibaba ignora referências quando há primeiro quadro')
  assert.doesNotMatch(exact.prompt, /Audio 1|Image \d/)
})

test('corte na mesma cena leva o fim do plano anterior; cena nova não', () => {
  const p = project(shot({ id: 'a', lastFrame: 'frames/a-last.png', endState: 'The door is open' }), shot({ id: 'b' }), shot({ id: 'c', scene: 'Rua' }))
  const b = planShot(p, p.shots[1], wan)
  assert.equal(b.references.at(-1).rel, 'frames/a-last.png')
  assert.match(b.prompt, /Image 3 is the last frame of the previous shot/)
  assert.match(b.prompt, /Carry over from the previous shot: The door is open\./)
  assert.match(b.prompt, /No dialogue, no voice-over\./)
  assert.equal(planShot(p, p.shots[2], wan).anchor, null)
  assert.equal(sceneAnchor(p, p.shots[1]), 'frames/a-last.png')
})

test('checagem grátis: fala longa, quem fala sem referência, tamanho repetido e cena sem plano aberto', () => {
  const p = project(
    shot({ id: 'a', size: 'close', dialogue: 'TEO: ' + 'palavra '.repeat(30) }),
    shot({ id: 'b', size: 'close', refs: ['CASA'], prompt: 'x', dialogue: 'TEO: Oi.' }),
    shot({ id: 'c', size: 'medium', narration: 'palavra '.repeat(40) }),
  )
  const codes = c.lintShots(p, wan).map((x) => `${x.code}:${x.shot}`)
  for (const want of ['speech-fast:1', 'speaker-ref:2', 'same-size:2', 'narration-long:3', 'no-establishing:1']) assert.ok(codes.includes(want), want)
  assert.equal(c.spokenText({ dialogue: 'TEO: Oi.\n"Vamos"\nHora: 10 e 15' }, ['TEO']), 'Oi. Vamos Hora: 10 e 15')
})

test('emenda exata só quando o plano começa mesmo no último quadro', () => {
  const a = { id: 'a', lastFrameAt: 4 }
  const clips = [{ shotId: 'a', from: 0, to: null }, { shotId: 'b', from: 0, to: null }]
  const b = { id: 'b', frameMode: 'prev_last' }
  assert.equal(c.continuityCuts(clips, [a, b])[1].seam, true)
  assert.equal(c.continuityCuts(clips, [a, { ...b, guided: true }])[1].seam, undefined)
})

test('cor: aproxima planos da cena, nunca separa emendados e ignora outras cenas', () => {
  const stats = [{ y: 100, u: 128, v: 128 }, { y: 130, u: 120, v: 135 }, { y: 130, u: 120, v: 135 }, { y: 40, u: 128, v: 128 }]
  const f = matchScene(stats, ['s', 's', 's', 'outra'], [false, false, true, false])
  assert.match(f[0], /val\+9\.00/)
  assert.equal(f[1], f[2])
  assert.equal(f[3], '')
  assert.equal(lookFilter({ letterbox: true }, 1080, 1920), '', 'sem tarja em vídeo vertical')
})

test('narração nunca se sobrepõe e áudio em pedaços é remontado', () => {
  const at = placeNarration([{ item: 1, seconds: 2 }, { item: 0, seconds: 8 }], [{ start: 0, end: 5 }, { start: 5, end: 10 }], 20).map((x) => x.at)
  assert.deepEqual(at, [0.4, 8.65])
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(50, 7)])
  const b64 = mp3.toString('base64')
  const sse = (parts) => parts.map((data) => `data: ${JSON.stringify({ choices: [{ delta: { audio: { data } } }] })}\n\n`).join('') + 'data: {"usage":{"cost":0.1}}\n\ndata: [DONE]\n'
  assert.deepEqual(parseAudio(sse([b64.slice(0, 7), b64.slice(7)])).audio, mp3)
  assert.deepEqual(parseAudio(sse([mp3.subarray(0, 4).toString('base64'), mp3.subarray(4).toString('base64')])).audio, mp3)
  assert.equal(parseAudio(sse([b64])).cost, 0.1)
  assert.equal(audioExt(mp3), 'mp3')
  assert.equal(audioExt(wavFrom(Buffer.alloc(10))), 'wav')
})

test('revisão com nota: fraca manda reescrever; resposta fora do formato não perde o texto pago', () => {
  const s = { hook: 8, conflict: 8, turn: 8, ending: 8, dialogue: 8, feasibility: 8 }
  assert.equal(reviewData({ scores: s }, '').score.weak, false)
  assert.equal(reviewData({ scores: { ...s, ending: 5 } }, '').score.weak, true)
  assert.deepEqual(reviewData(null, 'texto livre'), { text: 'texto livre', score: null })
  assert.equal(cleanStory({ want: 'nova' }, { want: 'velha', theme: 'fica' }).theme, 'fica')
})
