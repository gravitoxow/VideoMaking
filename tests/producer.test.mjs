// Produção completa com o provedor simulado: uma ideia entra, um filme com som, narração, capa e trailer sai.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
Object.assign(process.env, { VM_MOCK_QUIET: '1', VM_POLL_MS: '20', MOCK_WEAK_SCRIPT: '1', MOCK_BAD_SHOT: '2' })
const { mock } = await import('../tools/studio/mock-openrouter.mjs')
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${mock.address().port}/api/v1`
after(() => mock.close())
const sent = []
const nativeFetch = globalThis.fetch
let voiceDown = false
globalThis.fetch = (url, init) => {
  if (voiceDown && String(url).endsWith('/audio/speech')) return Promise.resolve(Response.json({ error: { message: 'modelo fora do ar' } }, { status: 404 }))
  if (init?.method === 'POST') sent.push({ path: new URL(url).pathname, body: JSON.parse(init.body) })
  return nativeFetch(url, init)
}
const { createProject, loadProject, patchProject, spent } = await import('../tools/studio/project.mjs')
const { produce, productionSteps, genNarration } = await import('../tools/studio/producer.mjs')
const { isActive } = await import('../tools/studio/runner.mjs')
const { probe } = await import('../tools/studio/edit.mjs')
const { loadVideoModels } = await import('../tools/studio/videoModels.mjs')
await loadVideoModels()

const idle = async (id) => {
  const end = Date.now() + 180_000 // a película deixa a montagem mais demorada
  while (isActive(id)) {
    if (Date.now() > end) throw new Error('A produção não terminou.')
    await new Promise((r) => setTimeout(r, 50))
  }
  return loadProject(id)
}
const make = (patch = {}) => {
  const p = createProject({ title: 'Teste' })
  return patchProject(p.id, (q) => {
    q.idea.text = 'Um robô guarda a última lâmpada.'
    q.idea.targetSeconds = 30
    Object.assign(q.budget, { limit: 10, approvedAt: Date.now(), reviewFirst: false }, patch)
  })
}

test('sem orçamento aprovado nada começa', () => {
  const { id } = make({ limit: 0, approvedAt: null })
  assert.throws(() => produce(id), /Aprove o orçamento/)
  assert.equal(sent.length, 0)
  assert.equal(loadProject(id).production, undefined)
})

test('da ideia ao filme: para nos planos, reescreve roteiro fraco, supervisor pausa e tudo se encaixa', { timeout: 180_000 }, async () => {
  const { id } = make()
  produce(id)
  let p = await idle(id)
  assert.equal(p.run.state, 'review', p.run.detail)
  assert.match(p.run.detail, /3 planos prontos/)
  assert.equal(p.story.want, 'manter a lâmpada acesa')
  assert.equal(sent.filter((x) => /escrever o ROTEIRO/.test(x.body.messages?.[0]?.content)).length, 2, 'roteiro fraco é reescrito uma vez')
  assert.ok(p.scriptScore.average >= 8)
  assert.equal(sent.filter((x) => x.path.endsWith('/videos')).length, 0, 'nenhuma mídia antes da sua conferência')
  patchProject(id, (q) => (q.shots[0].narration = 'Ninguém mais passa por aqui.'))

  produce(id)
  p = await idle(id)
  assert.equal(p.run.state, 'review', p.run.detail)
  assert.match(p.run.detail, /antena mudou de cor/)
  assert.equal(p.shots[1].review.ok, false)
  assert.equal(p.shots[2].status, 'todo', 'o próximo plano não é pago enquanto você não decide')

  produce(id)
  p = await idle(id)
  assert.equal(p.run.state, 'done', p.run.detail)
  assert.deepEqual(productionSteps(p).filter((s) => s.state !== 'done'), [])
  const videos = sent.filter((x) => x.path.endsWith('/videos'))
  assert.equal(videos.length, 3, 'aceitar o plano reprovado não paga de novo')
  assert.ok(videos.every((x) => x.body.generate_audio === true))
  assert.match(videos[0].body.prompt, /No background music/)
  assert.match(videos[2].body.prompt, /Bolt says in Brazilian Portuguese: "Ainda não\. Só mais uma noite\."/)
  const file = (rel) => join(dir, 'studio', id, rel)
  for (const rel of [p.outputs.film.file, p.outputs.trailer.file, p.outputs.thumb.file, p.outputs.subtitles.file, p.outputs.music, p.refs[0].voiceSample, p.shots[0].narrationAudio.file]) assert.ok(existsSync(file(rel)), rel)
  assert.equal(p.outputs.film.resolution, '1080p')
  const film = await probe(file(p.outputs.film.file))
  assert.ok(film.hasAudio && film.duration > 28, `filme de ${film.duration}s`)
  assert.ok(spent(p) < 4 && p.spendLog.some((e) => e.kind === 'audio'))

  const before = sent.length
  await genNarration(id)
  assert.equal(sent.length, before, 'narração igual não é gravada (nem paga) de novo')
})

test('sem conseguir criar a voz, para antes de pagar os vídeos e não cobra a tentativa', { timeout: 60_000 }, async () => {
  const { id } = make({ limit: 10 })
  patchProject(id, (q) => (q.production = { startedAt: Date.now(), stopAtPlans: false, music: false }))
  const before = sent.filter((x) => x.path.endsWith('/videos')).length
  voiceDown = true
  produce(id, { stopAtPlans: false })
  const p = await idle(id)
  voiceDown = false
  assert.equal(p.run.state, 'review', p.run.detail)
  assert.match(p.run.detail, /Não consegui criar as vozes/)
  assert.equal(sent.filter((x) => x.path.endsWith('/videos')).length, before)
  assert.equal(p.spendLog.filter((x) => x.kind === 'audio').length, 0)
  assert.equal(productionSteps(p).find((x) => x.key === 'voices').state, 'skipped')
})
