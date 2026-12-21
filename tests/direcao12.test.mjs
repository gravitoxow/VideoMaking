// 1.2: fiscal de clichês, Dirigir e acabamento de cinema.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
process.env.VM_MOCK_QUIET = '1'
const { mock } = await import('../tools/studio/mock-openrouter.mjs')
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${mock.address().port}/api/v1`
const { cameraMove, findCliches } = await import('../tools/lib/cliches.mjs')
const { buildVideoPrompt, lintShots, normalizeEditPlan } = await import('../tools/studio/continuity.mjs')
const { finishVideo, probe, run } = await import('../tools/studio/edit.mjs')
const { lookFilter } = await import('../tools/studio/finish.mjs')
const { GUIDE } = await import('../tools/lib/core.mjs')
const { localApi } = await import('../tools/lib/localApi.mjs')
const { readLedger } = await import('../tools/lib/spend.mjs')
const server = createServer((req, res) => localApi(req, res, () => ((res.statusCode = 404), res.end())))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}/local-api`
after(() => (server.close(), mock.close()))

// tudo o que espera vem antes do primeiro teste: senão os servidores fecham no meio
let ffmpeg = true
try {
  await run(['-version'])
} catch {
  ffmpeg = false
}
const skip = ffmpeg ? false : 'ffmpeg não encontrado'
const source = join(dir, 'pe.mp4')
if (ffmpeg) await run(['-f', 'lavfi', '-i', 'testsrc=s=270x480:r=30:d=1.2', '-f', 'lavfi', '-i', 'sine=duration=1.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source])

const codes = (t) => findCliches(t).map((x) => x.code)

test('fiscal: aponta clichês em inglês e português e respeita o que é para evitar', () => {
  assert.deepEqual(codes('Cinematic shot, teal-orange grade, shallow depth of field, slow push in, slow motion. He looks sad.'), ['label', 'palette', 'blur', 'push', 'slowmo', 'emotion'])
  assert.deepEqual(codes('Plano cinematográfico em câmera lenta, luz dourada, fundo desfocado. Ela está triste.'), ['label', 'palette', 'blur', 'slowmo', 'emotion'])
  assert.deepEqual(codes('Regular speed, no slow motion. Sem câmera lenta.\nAvoid: cinematic look, bokeh, lens flare'), [])
  assert.deepEqual(codes('Tripod at hip height, 28mm. One bare bulb behind him. He folds the letter twice.'), [])
  assert.deepEqual(codes(''), [])
  assert.equal(cameraMove('Slow push in on the door'), 'aproximação')
  assert.equal(cameraMove('Locked-off wide'), '')
})

test('o exemplo do guia passa no próprio fiscal', () => {
  const example = GUIDE.match(/## Example\n[\s\S]*?\nPrompt:\n([\s\S]*?)\n\n## /)[1]
  assert.deepEqual(codes(example), [])
})

const shot = (id, prompt, x = {}) => ({ id, title: id, scene: `Cena ${id}`, duration: 5, refs: [], frameMode: 'none', prompt, audio: false, dialogue: '', status: 'todo', ...x })
const project = (shots, look = '') => ({ refs: [], shots, style: { look }, idea: { targetSeconds: 15, aspect: '16:9' } })
const long = ' The man in the grey coat crosses the wet yard, carries a heavy box, stops at the gate and puts it down on the step.'

test('Estúdio: avisa sem bloquear quando o plano ou o estilo usa a receita comum', () => {
  const p = project([1, 2, 3].map((n) => shot(`s${n}`, 'Cinematic slow push in.' + long)), 'Photoreal, teal-orange, rim light')
  const issues = lintShots(p)
  const has = issues.map((x) => `${x.shot}:${x.code}`)
  for (const want of ['1:cliche', '3:same-move', '0:cliche-look']) assert.ok(has.includes(want), `${want} em ${has}`)
  assert.ok(issues.filter((x) => /cliche|same-move/.test(x.code)).every((x) => x.severity === 'baixa'))
  assert.ok(!has.includes('2:same-move'))
})

test('prompt final pede velocidade normal, a não ser que o plano fale de velocidade', () => {
  assert.match(buildVideoPrompt(shot('a', 'He runs.')), /Regular speed, no slow motion\.\nAvoid:/)
  assert.doesNotMatch(buildVideoPrompt(shot('a', 'He falls in slow motion.')), /Regular speed/)
})

test('película: só liga quando pedida e não mexe em montagens salvas antes', () => {
  assert.equal(normalizeEditPlan({ look: { grain: true } }, []).plan.look.film, false)
  assert.equal(normalizeEditPlan({ look: { film: true } }, []).plan.look.film, true)
  const both = lookFilter({ film: true, grain: true }, 1920, 1080)
  assert.equal(both.match(/noise=/g).length, 1, 'grão simples não soma com a película')
  assert.equal(lookFilter({}, 1920, 1080), '')
})

test('acabamento: amplia vídeo em pé para 1080 de largura, mantém duração e som', { skip }, async () => {
  const out = join(dir, 'pronto.mp4')
  const r = await finishVideo(source, out)
  assert.deepEqual([r.width, r.height], [1080, 1920])
  assert.ok(Math.abs(r.duration - 1.2) < 0.15, `duração ${r.duration}`)
  assert.equal((await probe(out)).hasAudio, true)
  assert.equal(existsSync(`${out}.jpg`), false)
})

test('acabamento pela API: cria uma cópia na Galeria e recusa arquivo que não é vídeo', { skip }, async () => {
  const send = (body) => fetch(`${base}/finish?title=Onda`, { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body })
  const r = await (await send(readFileSync(source))).json()
  assert.equal(r.source, 'finish')
  assert.equal(r.path, undefined)
  assert.equal(r.resolution, '1080p')
  const list = await (await fetch(`${base}/outputs`)).json()
  assert.equal(list[0].title, 'Onda (acabamento)')
  const bad = await send('isto não é um vídeo')
  assert.equal(bad.status, 500)
  assert.match((await bad.json()).error, /Não consegui aplicar/)
  assert.equal((await (await fetch(`${base}/outputs`)).json()).length, 1)
  assert.equal((await fetch(`${base}/finish`, { method: 'POST', headers: { origin: 'https://fora.com' }, body: 'x' })).status, 403)
})

test('Dirigir: devolve o texto e o custo, registra o gasto e recusa pedido vazio sem cobrar', async () => {
  const post = (body) => fetch(`${base}/direct`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post({ prompt: '  ' })).status, 400)
  assert.equal(readLedger().length, 0)
  const r = await (await post({ prompt: 'uma onda', model: 'alibaba/happywan', duration: 5, references: [{ kind: 'image', name: 'praia' }] })).json()
  assert.match(r.text, /Tripod/)
  assert.equal(r.cost, 0.01)
  assert.equal(readLedger().length, 1)
})
