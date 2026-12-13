// API do Estúdio de verdade (sem OpenRouter): validações, arquivos, continuidade e retomada depois de fechar o app.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { localApi } = await import('../tools/localApi.mjs')
const { createServer } = await import('node:http')
const server = createServer((req, res) => localApi(req, res, () => ((res.statusCode = 404), res.end())))
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
after(() => server.close())

const APP = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' }

function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body)
    const req = request({ host: '127.0.0.1', port, method, path: `/local-api/studio${path}`, headers: { 'content-type': 'application/json', ...APP } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        let json = null
        try {
          json = JSON.parse(buf.toString('utf8'))
        } catch {
          /* não é JSON */
        }
        resolve({ status: res.statusCode, headers: res.headers, json, buf })
      })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const LONG = 'Medium shot, slow push in, warm practical light, dust in the air, quiet street at night, the robot moves carefully.'

const created = await call('POST', '/projects', { title: 'A Última Luz' })
const id = created.json.id

test('cria o projeto com checagem, durações do modelo e estimativa', () => {
  assert.equal(created.status, 200)
  assert.equal(created.json.title, 'A Última Luz')
  assert.ok([5, 10, 15].every((d) => created.json.durations.includes(d)))
  assert.equal(Math.max(...created.json.durations), 15, 'bloco nunca passa de 15 s')
  assert.deepEqual(created.json.lint, [])
  assert.equal(typeof created.json.estimate.suggested, 'number')
  assert.equal(created.json.busy, null)
})

test('ideia: formato, duração e idioma só aceitam valores válidos', async () => {
  const r = await call('PUT', `/projects/${id}/fields`, { idea: { aspect: '4:3', targetSeconds: 99999, language: 'klingon', logline: 'x'.repeat(5000) } })
  assert.equal(r.status, 200)
  const p = (await call('GET', `/projects/${id}`)).json
  assert.notEqual(p.idea.aspect, '4:3')
  assert.ok(p.idea.targetSeconds <= 900)
  assert.notEqual(p.idea.language, 'klingon')
  assert.ok(p.idea.logline.length <= 600)
})

test('bloco novo já nasce na duração do modelo, com os tempos do prompt reescalados', async () => {
  await call('POST', `/projects/${id}/refs`, { code: 'bolt', name: 'Bolt' })
  const r = await call('POST', `/projects/${id}/shots`, { title: 'Abertura', duration: 20, refs: ['BOLT', 'NAOEXISTE'], frameMode: 'start_image', startImage: { prompt: 'Bolt under the lamp' }, prompt: `[[BOLT]] polishes the lamp. Shot 1 [0-10s] ${LONG} Shot 2 [10-20s] ${LONG}` })
  assert.equal(r.status, 200)
  const s = r.json.project?.shots?.[0] ?? (await call('GET', `/projects/${id}`)).json.shots[0]
  assert.equal(s.duration, 15)
  assert.match(s.prompt, /\[0-7\.5s\].*\[7\.5-15s\]/s)
  assert.deepEqual(s.refs, ['BOLT'], 'código inexistente não entra no bloco')
  // mudar a duração reescala os tempos de novo
  await call('PUT', `/projects/${id}/shots/${s.id}`, { duration: 10 })
  const after = (await call('GET', `/projects/${id}`)).json.shots[0]
  assert.equal(after.duration, 10)
  assert.match(after.prompt, /\[0-5s\].*\[5-10s\]/s)
})

test('prévia mostra o prompt que vai de verdade (descrição fixa e estilo incluídos)', async () => {
  await call('PUT', `/projects/${id}/refs/BOLT`, { lock: 'small rusty robot with one round blue eye' })
  await call('PUT', `/projects/${id}/fields`, { style: { look: 'moody 35mm film, sodium street light' } })
  const s = (await call('GET', `/projects/${id}`)).json.shots[0]
  const r = await call('GET', `/projects/${id}/shots/${s.id}/preview`)
  assert.equal(r.status, 200)
  assert.match(r.json.prompt, /small rusty robot with one round blue eye/)
  assert.match(r.json.prompt, /Style: moody 35mm film, sodium street light\./)
  assert.match(r.json.prompt, /Avoid:/)
  assert.deepEqual(r.json.missing, ['BOLT'], 'sem imagem ainda: avisa que a referência não vai junto')
})

test('uploads: só imagem/áudio de verdade, com mensagem clara', async () => {
  const bad = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: 'data:image/heic;base64,AAAA' })
  assert.equal(bad.status, 400)
  assert.match(bad.json.error, /PNG, JPG ou WEBP/)
  const html = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' })
  assert.equal(html.status, 400)
  const music = await call('POST', `/projects/${id}/music`, { dataUrl: PNG })
  assert.equal(music.status, 400)
  assert.match(music.json.error, /MP3/)
  const ok = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: PNG })
  assert.equal(ok.status, 200)
  const ref = (await call('GET', `/projects/${id}`)).json.refs[0]
  assert.match(ref.image, /^assets\/BOLT-image-.*\.png$/)
  // mudar a descrição fixa depois da imagem marca a imagem como desatualizada
  await call('PUT', `/projects/${id}/refs/BOLT`, { lock: 'tall chrome robot' })
  const p = (await call('GET', `/projects/${id}`)).json
  assert.equal(p.refs[0].imageOutdated, true)
  assert.ok(p.lint.some((i) => i.code === 'ref-outdated'))
})

test('arquivos: nada fora da pasta do projeto, download com nome do filme', async () => {
  const esc = await call('GET', `/projects/${id}/file?p=${encodeURIComponent('../../.env.local')}`)
  assert.equal(esc.status, 400)
  mkdirSync(join(dir, 'studio', id, 'final'), { recursive: true })
  writeFileSync(join(dir, 'studio', id, 'final', 'legendas.srt'), '1\n00:00:01,000 --> 00:00:02,000\nOi\n')
  const srt = await call('GET', `/projects/${id}/file?p=${encodeURIComponent('final/legendas.srt')}&download=1`)
  assert.equal(srt.status, 200)
  assert.match(srt.headers['content-disposition'], /attachment; filename="A-Ultima-Luz-legendas\.srt"/)
  const p = (await call('GET', `/projects/${id}`)).json
  const img = await call('GET', `/projects/${id}/file?p=${encodeURIComponent(p.refs[0].image)}`)
  assert.equal(img.status, 200)
  assert.equal(img.headers['content-type'], 'image/png')
})

test('orçamento: obrigatório, com teto de segurança, antes de gerar', async () => {
  const run = await call('POST', `/projects/${id}/run`, { task: 'videos' })
  assert.equal(run.status, 400)
  assert.match(run.json.error, /orçamento/i)
  assert.equal((await call('POST', `/projects/${id}/budget`, { limit: 0 })).status, 400)
  assert.equal((await call('POST', `/projects/${id}/budget`, { limit: 500 })).status, 400)
})

test('plano de edição salvo vira por id de bloco e descarta lixo', async () => {
  const s = (await call('GET', `/projects/${id}`)).json.shots[0]
  await call('PUT', `/projects/${id}/fields`, { editPlan: { clips: [{ shot: 1, transition: 'explode' }, { shotId: 'fantasma' }], fade: -3, titleCard: { text: '' } } })
  const p = (await call('GET', `/projects/${id}`)).json
  assert.deepEqual(p.editPlan.clips.map((c) => c.shotId), [s.id])
  assert.equal(p.editPlan.clips[0].transition, 'cut')
  assert.equal(p.editPlan.fade, 0)
  assert.equal(p.editPlan.titleCard, null)
})

test('app fechado no meio: retoma sem pagar de novo e nunca reenvia às cegas', async () => {
  const file = join(dir, 'studio', id, 'project.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const base = raw.shots[0]
  raw.run = { state: 'running', task: 'videos', updatedAt: Date.now() }
  raw.shots = [
    { ...base, id: 'sjob', status: 'running', jobId: 'job-123' }, // já enviado: retoma o mesmo job
    { ...base, id: 'snojob', status: 'running', jobId: undefined }, // caiu durante o envio: pode ter cobrado
  ]
  writeFileSync(file, JSON.stringify(raw))
  const p = (await call('GET', `/projects/${id}`)).json
  assert.equal(p.run.state, 'paused')
  assert.equal(p.shots[0].status, 'todo')
  assert.equal(p.shots[0].jobId, 'job-123')
  assert.equal(p.shots[1].status, 'error')
  assert.equal(p.shots[1].uncertain, true)
  assert.match(p.shots[1].error, /openrouter\.ai\/activity/)
})
