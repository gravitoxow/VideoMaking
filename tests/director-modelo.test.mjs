// 0.9.2: o Diretor automático escolhia "Gemini Omni 1.2 Flash" (um modelo de VÍDEO) e o planejamento falhava
// com "o Diretor não devolveu texto". Estes testes garantem que só modelos de texto viram Diretor.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { startServer } = await import('../server/server.mjs')
const { completion, isTextModel, picks, resolveRoles } = await import('../tools/studio/llm.mjs')

const price = (prompt, completion) => ({ prompt, completion })
// Como a OpenRouter lista hoje: o Gemini Omni é o "gemini…flash" mais novo e diz que sai texto E vídeo.
const OPENROUTER_MODELS = [
  {
    id: 'google/gemini-omni-1.2-flash',
    name: 'Google: Gemini Omni 1.2 Flash',
    created: 400,
    pricing: price('0.0000015', '0.000009'),
    architecture: { modality: 'text+image+video->text+video', input_modalities: ['text', 'image', 'video'], output_modalities: ['text', 'video'] },
    supported_parameters: ['include_reasoning', 'max_tokens', 'reasoning', 'temperature'],
  },
  { id: 'google/veo-5', name: 'Google: Veo 5', created: 390, pricing: price('0.000001', '0.00001') },
  { id: 'google/gemini-3.7-flash', name: 'Google: Gemini 3.7 Flash', created: 300, pricing: price('0.0000003', '0.0000025'), architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
  { id: 'google/gemini-3.7-flash-image', name: 'Google: Nano Banana', created: 350, pricing: price('0.0000003', '0.0000025'), architecture: { output_modalities: ['image', 'text'] } },
  { id: 'anthropic/claude-sonnet-5.5', name: 'Anthropic: Claude Sonnet 5.5', created: 200, pricing: price('0.000003', '0.000015'), architecture: { output_modalities: ['text'] }, supported_parameters: ['reasoning'] },
  { id: 'anthropic/claude-opus-5.5', name: 'Anthropic: Claude Opus 5.5', created: 100, pricing: price('0.000005', '0.000025'), architecture: { output_modalities: ['text'] }, supported_parameters: ['reasoning'] },
]

const server = await startServer({ distDir: dir, port: 0, token: 'test' })
const base = 'http://127.0.0.1:' + server.address().port + '/local-api/studio'
const request = globalThis.fetch
const replies = [],
  calls = []
globalThis.fetch = async (path, opts) => {
  if (path.endsWith('/videos/models')) return Response.json({ data: [] })
  if (path.endsWith('/models')) return Response.json({ data: OPENROUTER_MODELS })
  assert.ok(path.endsWith('/chat/completions'))
  calls.push(JSON.parse(opts.body))
  const r = replies.shift()
  return r instanceof Response ? r : Response.json({ usage: { cost: 0.01 }, ...r })
}
after(() => {
  globalThis.fetch = request
  server.close()
})
async function api(path, body, method = 'POST', expected = 200) {
  const res = await request(base + path, {
    method,
    headers: { 'x-vm-session': 'test', 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  })
  const data = await res.json()
  assert.equal(res.status, expected, JSON.stringify(data).slice(0, 300))
  return data
}

test('só modelos que respondem em texto podem ser Diretor', () => {
  const [omni, veo, flash, image, sonnet] = OPENROUTER_MODELS
  assert.equal(isTextModel(omni), false)
  assert.equal(isTextModel(veo), false, 'sem "architecture", o id de mídia decide')
  assert.equal(isTextModel(image), false)
  assert.equal(isTextModel(flash), true)
  assert.equal(isTextModel(sonnet), true)
  assert.equal(isTextModel({ id: 'acme/chat-9' }), true)
})

test('escolha automática ignora o Gemini Omni mesmo se ele aparecer na lista', () => {
  const all = OPENROUTER_MODELS.map((m) => ({ id: m.id, created: m.created }))
  assert.deepEqual(picks(all), { flash: 'google/gemini-3.7-flash', sonnet: 'anthropic/claude-sonnet-5.5', opus: 'anthropic/claude-opus-5.5' })
  // sem nenhum Gemini de texto, o rápido vira um Claude (nunca o Omni)
  const noGemini = all.filter((m) => !/gemini-3\.7/.test(m.id))
  assert.equal(picks(noGemini).flash, 'anthropic/claude-sonnet-5.5')
})

test('modelo salvo que não é de texto volta para o automático e é avisado', () => {
  const models = [{ id: 'google/gemini-3.7-flash', created: 3 }, { id: 'anthropic/claude-sonnet-5.5', created: 2 }]
  const r = resolveRoles(models, { directorPreset: 'balanced', directorFast: 'google/gemini-omni-1.2-flash', directorSmart: '', editorModel: '' })
  assert.equal(r.fast, 'google/gemini-3.7-flash')
  assert.equal(r.smart, 'anthropic/claude-sonnet-5.5')
  assert.deepEqual(r.replaced, { fast: 'google/gemini-omni-1.2-flash' })
  assert.equal(r.auto.smart, 'anthropic/claude-sonnet-5.5')
  // escolha válida é respeitada
  assert.equal(resolveRoles(models, { directorPreset: 'balanced', directorSmart: 'google/gemini-3.7-flash' }).smart, 'google/gemini-3.7-flash')
  // sem lista (OpenRouter fora do ar) a escolha salva continua valendo
  assert.equal(resolveRoles([], { directorPreset: 'balanced', directorFast: 'x/y' }).fast, 'x/y')
})

test('mensagens de erro do Diretor dizem a causa e onde trocar o modelo', () => {
  const read = (j) => completion(j, 'mock', 0.01)
  assert.throws(() => read({ choices: [{ message: { content: null } }] }), /não devolveu texto.*botão "Diretor"/)
  assert.throws(() => read({ choices: [{ message: { content: '', reasoning: 'x' }, finish_reason: 'length' }] }), /pensando.*botão "Diretor"/)
  assert.throws(() => read({ error: { code: 502, message: 'Upstream timed out' } }), /502.*Upstream timed out/)
})

test('Planejar shots usa o Claude e as ideias usam o Gemini de texto, mesmo com o Omni salvo', async () => {
  const m = await api('/models', undefined, 'GET')
  assert.ok(!m.models.some((x) => /omni|veo|image/.test(x.id)), 'lista do seletor só tem modelos de texto')
  assert.ok(!m.featured.some((x) => /omni/.test(x.id)))
  assert.equal(m.roles.fast, 'google/gemini-3.7-flash')
  assert.equal(m.roles.smart, 'anthropic/claude-sonnet-5.5')

  // quem já tinha o Omni salvo (escolhido à mão ou herdado) é trocado e avisado
  await api('/settings', { directorFast: 'google/gemini-omni-1.2-flash' })
  const m2 = await api('/models', undefined, 'GET')
  assert.equal(m2.roles.fast, 'google/gemini-3.7-flash')
  assert.equal(m2.roles.replaced.fast, 'google/gemini-omni-1.2-flash')

  const p = await api('/projects', { title: 'Deserto Cinza' })
  await api('/projects/' + p.id + '/fields', { script: 'CENA 1 — Deserto cinza. Um viajante encontra uma porta na areia.' }, 'PUT')
  replies.push({ choices: [{ message: { content: JSON.stringify({ shots: [{ prompt: 'A traveler finds a door in grey sand', duration: 10 }], more: false }) } }] })
  const r = await api('/projects/' + p.id + '/director/shots')
  assert.equal(calls.at(-1).model, 'anthropic/claude-sonnet-5.5')
  assert.equal(r.project.shots.length, 1)

  replies.push({ choices: [{ message: { content: JSON.stringify({ ideas: [{ title: 'A', logline: 'B', why: 'C' }] }) } }] })
  await api('/projects/' + p.id + '/director/ideas', { seed: '' })
  assert.equal(calls.at(-1).model, 'google/gemini-3.7-flash')

  // trocar o Diretor de planos pela tela vale na próxima chamada
  await api('/settings', { directorSmart: 'anthropic/claude-opus-5.5' })
  replies.push({ choices: [{ message: { content: JSON.stringify({ ok: true, issues: [], summary: 'ok' }) } }] })
  await api('/projects/' + p.id + '/director/shotsReview')
  assert.equal(calls.at(-1).model, 'anthropic/claude-opus-5.5')

  // erro do provedor (HTTP 400) chega com a mensagem dele
  replies.push(Response.json({ error: { message: 'This model only supports the video generation API' } }, { status: 400 }))
  const err = await api('/projects/' + p.id + '/director/shotsReview', {}, 'POST', 400)
  assert.match(err.error, /only supports the video generation API.*botão "Diretor"/)
})
