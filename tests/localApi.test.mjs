// A API local de verdade, num servidor de teste: o app passa, sites de fora são barrados.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { localApi } = await import('../tools/lib/localApi.mjs')
const { createServer } = await import('node:http')
const server = createServer((req, res) => localApi(req, res, () => ((res.statusCode = 404), res.end())))
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
after(() => server.close())

const APP = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' }

function call(method, path, { headers = APP, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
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

test('o próprio app consegue ler e salvar limites', async () => {
  assert.equal((await call('GET', '/local-api/spend')).status, 200)
  const r = await call('POST', '/local-api/settings', { body: { daily: 7, perVideo: 3, confirmAbove: 1 } })
  assert.equal(r.status, 200)
  assert.equal(r.json.daily, 7)
})

test('site de fora NÃO consegue mudar limites, chave ou ligar o Estúdio (CSRF)', async () => {
  const evil = { host: `127.0.0.1:${port}`, origin: 'https://site-malicioso.com', 'content-type': 'text/plain' }
  for (const [path, body] of [
    ['/local-api/settings', { daily: 99999 }],
    ['/local-api/key', { apiKey: 'sk-do-atacante' }],
    ['/local-api/studio/projects', { title: 'x' }],
    ['/local-api/spend/reserve', { usd: 0 }],
  ]) {
    const r = await call('POST', path, { headers: evil, body })
    assert.equal(r.status, 403, path)
  }
  assert.equal((await call('GET', '/local-api/spend')).json.daily, 7)
})

test('DNS rebinding (Host de outro domínio) e pedidos cross-site são barrados', async () => {
  assert.equal((await call('GET', '/local-api/spend', { headers: { host: 'rebind.evil.com' } })).status, 403)
  assert.equal((await call('GET', '/local-api/outputs', { headers: { host: `127.0.0.1:${port}`, 'sec-fetch-site': 'cross-site' } })).status, 403)
})

test('reserva -> confirma -> custo real pela API (fluxo novo do app)', async () => {
  const r = await call('POST', '/local-api/spend/reserve', { body: { usd: 1.5, model: 'alibaba/happywan' } })
  assert.equal(r.status, 200)
  assert.ok(r.json.reservation)
  assert.equal(r.json.today, 1.5)
  await call('POST', '/local-api/spend/commit', { body: { reservation: r.json.reservation, job_id: 'gen-1' } })
  const s = await call('POST', '/local-api/spend/settle', { body: { job_id: 'gen-1', usd: 0.9 } })
  assert.equal(s.json.today, 0.9)
  const big = await call('POST', '/local-api/spend/reserve', { body: { usd: 4 } })
  assert.equal(big.status, 409)
  assert.match(big.json.error, /limite por vídeo/)
})

test('corpo gigante é recusado sem travar o servidor', async () => {
  const r = await call('POST', '/local-api/key', { body: JSON.stringify({ apiKey: 'x'.repeat(2_000_000) }) })
  assert.equal(r.status, 413)
})

test('vídeo da galeria com Range (pular no vídeo)', async () => {
  mkdirSync(join(dir, 'outputs'), { recursive: true })
  writeFileSync(join(dir, 'outputs', 'teste.mp4'), Buffer.alloc(1000, 7))
  const full = await call('GET', '/local-api/outputs/file/teste.mp4')
  assert.equal(full.status, 200)
  assert.equal(full.buf.length, 1000)
  const part = await call('GET', '/local-api/outputs/file/teste.mp4', { headers: { ...APP, range: 'bytes=-100' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers['content-range'], 'bytes 900-999/1000')
  assert.equal(part.buf.length, 100)
  const bad = await call('GET', '/local-api/outputs/file/teste.mp4', { headers: { ...APP, range: 'bytes=5000-' } })
  assert.equal(bad.status, 416)
  assert.equal((await call('GET', '/local-api/outputs/file/..%2F.env.local')).status, 404)
})

test('Estúdio: editar um bloco respeita as regras (≤15 s, modo conhecido) e explica o que falta', async () => {
  const p = (await call('POST', '/local-api/studio/projects', { body: { title: 'Teste' } })).json
  assert.ok(p.id)
  const withShot = (await call('POST', `/local-api/studio/projects/${p.id}/shots`, { body: { title: 'Bloco 1' } })).json
  const sid = withShot.shots[0].id
  const r = await call('PUT', `/local-api/studio/projects/${p.id}/shots/${sid}`, { body: { duration: 99, refs: ['NAO-EXISTE'], audio: 'sim' } })
  assert.equal(r.status, 200)
  assert.equal(r.json.shots[0].duration, 15)
  assert.deepEqual(r.json.shots[0].refs, [])
  assert.equal(r.json.shots[0].audio, true)
  const bad = await call('PUT', `/local-api/studio/projects/${p.id}/shots/${sid}`, { body: { frameMode: 'qualquer' } })
  assert.equal(bad.status, 400)
  const gone = await call('PUT', `/local-api/studio/projects/${p.id}/shots/s-sumiu`, { body: { title: 'x' } })
  assert.equal(gone.status, 400)
  assert.match(gone.json.error, /não existe mais/)
  const ref = await call('PUT', `/local-api/studio/projects/${p.id}/refs/NADA`, { body: { name: 'x' } })
  assert.match(ref.json.error, /NADA não existe/)
})

test('Estúdio: custo de imagem nunca vira zero', async () => {
  const r = await call('POST', '/local-api/studio/settings', { body: { imageCostUsd: 0 } })
  assert.equal(r.json.settings.imageCostUsd, 0.01)
  const r2 = await call('POST', '/local-api/studio/settings', { body: { imageCostUsd: 'abc', directorPreset: 'hackeado' } })
  assert.equal(r2.json.settings.imageCostUsd, 0.01)
  assert.equal(r2.json.settings.directorPreset, 'balanced')
})
