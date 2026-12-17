import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { startServer } = await import('../server/server.mjs')
const { completion } = await import('../tools/studio/llm.mjs')
const { run, probe } = await import('../tools/studio/edit.mjs')
const { splitTime, batchData } = await import('../tools/studio/economy.mjs')
const { findModel } = await import('../tools/studio/videoModels.mjs')
const server = await startServer({ distDir: dir, port: 0, token: 'test' })
const url = 'http://127.0.0.1:' + server.address().port + '/local-api/studio/projects'
const request = globalThis.fetch
const replies = [],
  calls = []
globalThis.fetch = async (path, opts) => {
  if (path.endsWith('/videos/models')) return Response.json({ data: [] })
  if (path.endsWith('/models'))
    return Response.json({
      data: [{ id: 'google/gemini-flash', pricing: { prompt: '0.0000003', completion: '0.0000025' }, architecture: { input_modalities: ['image', 'text'] } }],
    })
  assert.ok(path.endsWith('/chat/completions'))
  calls.push(JSON.parse(opts.body))
  return Response.json({ usage: { cost: 0.012 }, choices: [replies.shift()] })
}
after(() => {
  globalThis.fetch = request
  server.close()
})
async function api(path = '', body = {}, method = 'POST', expected = 200) {
  const res = await request(url + path, {
    method,
    headers: { 'x-vm-session': 'test', 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })
  const data = await res.json()
  assert.equal(res.status, expected, JSON.stringify(data).slice(0, 250))
  return data
}
test('Diretor lê partes de texto sem expor raciocínio e distingue falhas', () => {
  const read = (message, finish_reason) => completion({ choices: [{ message, finish_reason }] }, 'mock', 0.01)
  assert.equal(
    read({
      content: [
        { type: 'reasoning', text: 'interno' },
        { type: 'text', text: 'abc' },
        { type: 'output_text', text: 'd' },
      ],
    }).text,
    'abcd',
  )
  assert.throws(() => read({ content: null }, 'length'), /tokens/)
  assert.throws(() => read({ content: null }, 'content_filter'), /bloqueada/)
  assert.throws(() => read({ content: ' ', reasoning: 'interno' }), /raciocínio/)
  assert.throws(() => read({ content: null }), /vazia/)
  assert.throws(() => batchData({ shots: [{}] }), /inválido/)
  assert.deepEqual(splitTime(60, findModel('alibaba/happywan')), [15, 15, 15, 15])
})
test('sessão desktop, orçamento e retomada após resposta sem texto', async () => {
  assert.equal((await request(url)).status, 403)
  const p = await api()
  assert.ok(p.estimate.total >= 3)
  const base = '/' + p.id
  await api(base + '/fields', { script: 'CENA 1 — Passos na areia.', planningLimit: 0 }, 'PUT')
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 0)
  await api(base + '/fields', { planningLimit: 0.5 }, 'PUT')
  const part = (prompt, more) => ({ message: { content: [{ type: 'text', text: JSON.stringify({ shots: [{ prompt, duration: 10 }], more }) }] } })
  replies.push(part('primeiro', true), { message: { content: null }, finish_reason: 'length' }, part('segundo', false))
  const plan = () => api(base + '/director/shots')
  assert.equal((await plan()).project.pendingPlan.shots.length, 1)
  const err = await api(base + '/director/shots', {}, 'POST', 400)
  assert.match(err.error, /tokens/)
  assert.equal(calls.length, 2)
  const q = (await plan()).project
  assert.deepEqual(
    q.shots.map((x) => x.prompt),
    ['primeiro', 'segundo'],
  )
  assert.equal(q.spent, 0.036)
  assert.equal(q.pendingPlan, undefined)
  assert.equal(calls.length, 3)
  replies.push({ message: { content: '{oops' } })
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 4)
  assert.equal((await api(base, {}, 'GET')).shots.length, 2)
  await api(base + '/budget', { limit: 0.05 })
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 4)
})
test('curta local, restauração de takes e exportação sem chamada paga', async () => {
  const before = calls.length
  const base = '/' + (await api()).id
  await api(base + '/fields', { idea: { text: 'Uma luz aparece.', targetSeconds: 10 } }, 'PUT')
  const p = (await api(base + '/director/local')).project
  assert.equal(p.shots.length, 1)
  const id = p.shots[0].id
  const path = base + '/shots/' + id
  const png = join(dir, 'start.png')
  await run(['-f', 'lavfi', '-i', 'testsrc=size=320x180', '-frames:v', '1', png])
  await api(path + '/upload-start', { activate: true, dataUrl: 'data:image/png;base64,' + readFileSync(png).toString('base64') })
  assert.equal((await api(path + '/production', { model: 'local' })).estimate.videos, 0)
  async function render(redoShot) {
    let result = await api(base + '/run', { task: 'videos', redoShot })
    for (let i = 0; result.active && i < 400; i++) {
      await delay(100)
      result = await api(base, {}, 'GET')
    }
    assert.equal(result.shots[0].status, 'done', result.run.detail)
    assert.equal(result.spent, 0)
    return result.shots[0].clip
  }
  const first = await render()
  assert.notEqual(await render(id), first)
  const restored = await api(path + '/restore', { clip: first })
  assert.equal(restored.shots[0].clip, first)
  const film = await api(base + '/make/film', { resolution: '480p' })
  const info = await probe(join(dir, 'studio', p.id, film.outputs.film.file))
  assert.ok(info.duration > 9.8)
  assert.equal(calls.length, before)
  replies.push({ message: { content: JSON.stringify({ reply: 'Luz consistente', prompt: '' }) } })
  const review = await api(base + '/director/inspect', { shotId: id })
  assert.equal(review.project.shots[0].analysis, 'Luz consistente')
  assert.equal(calls.at(-1).messages[1].content.length, 4)
})

test('recuperação de arquivo inválido bloqueia novos gastos e conserva referências reutilizadas', async () => {
  const a = await api()
  const b = await api()
  const src = '/' + a.id
  const dst = '/' + b.id
  await api(src + '/refs', { code: 'ATOR' })
  await api(src + '/budget', { limit: 1 })
  replies.push({
    message: {
      images: [
        { image_url: { url: 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' } },
      ],
    },
  })
  const result = await api(src + '/refs/ATOR/generate')
  assert.equal(result.spent, 0.012)
  const reused = await api(dst + '/reuse', { project: a.id, code: 'ATOR' })
  assert.equal(reused.spent, 0)
  assert.equal(reused.refs[0].code, 'ATOR')
  await api(dst + '/budget', { limit: 1 })
  await api(dst + '/fields', { memory: 'Teste' }, 'PUT')
  writeFileSync(join(dir, 'studio', b.id, 'project.json'), '{')
  const recovered = await api(dst, {}, 'GET')
  assert.equal(recovered.recovered, true)
  assert.equal(recovered.budget.approvedAt, null)
  assert.equal(recovered.planningLimit, 0)
  assert.equal(recovered.refs[0].code, 'ATOR')
  const before = calls.length
  await api(dst + '/director/ideas', {}, 'POST', 400)
  assert.equal(calls.length, before)
})
