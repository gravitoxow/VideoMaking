// startGeneration/follow contra uma OpenRouter de mentira (nada é cobrado de verdade).
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, after } from 'node:test'
import { freshDataDir } from './helpers.mjs'

freshDataDir()
let mode = 'ok'
let submits = 0
const server = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    const send = (st, o) => {
      res.statusCode = st
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(o))
    }
    if (req.method === 'POST' && req.url.endsWith('/videos')) {
      submits++
      if (mode === 'reject') return send(400, { error: { message: 'prompt recusado' } })
      if (mode === 'drop') return req.socket.destroy()
      return send(200, { id: `job-${submits}`, status: 'pending' })
    }
    const m = req.url.match(/\/videos\/([^/?]+)(\/content)?/)
    if (m && m[2]) {
      res.setHeader('Content-Type', 'video/mp4')
      return res.end(Buffer.from('mp4 de mentira'))
    }
    if (m) return send(200, { id: m[1], status: 'completed', usage: { cost: 0.37 }, urls: [] })
    send(404, { error: { message: 'rota' } })
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${server.address().port}/api/v1`
process.env.VM_POLL_MS = '10'
after(() => server.close())

const core = await import('../tools/lib/core.mjs')
const spend = await import('../tools/lib/spend.mjs')
const base = { prompt: 'um gato astronauta', duration: 5, resolution: '480p', source: 'cli' }

test('envio aceito: reserva vira gasto do job; ao terminar, o custo real entra no lugar', async () => {
  mode = 'ok'
  const r = await core.startGeneration({ ...base, seed: 1 })
  assert.equal(r.job.id, 'job-1')
  const e = spend.readLedger().find((x) => x.job_id === 'job-1')
  assert.equal(e.usd, 0.25)
  assert.equal(e.pending, false)
  const rec = await core.follow('job-1', { prompt: base.prompt })
  assert.equal(rec.cost, 0.37)
  assert.equal(spend.readLedger().find((x) => x.job_id === 'job-1').usd, 0.37)
})

test('mesmo pedido em menos de 15 min acompanha o job original (não paga de novo)', async () => {
  const before = submits
  const r = await core.startGeneration({ ...base, seed: 2 })
  assert.equal(r.duplicateOf, 'job-1')
  assert.equal(submits, before)
})

test('OpenRouter recusou: a reserva é devolvida', async () => {
  mode = 'reject'
  const today = spend.summary().today
  await assert.rejects(core.startGeneration({ ...base, prompt: 'outro pedido' }), /recusado/)
  assert.equal(spend.summary().today, today)
  assert.ok(!spend.readLedger().some((e) => e.pending))
})

test('conexão caiu no envio: a reserva continua contando (o vídeo pode ter sido criado)', async () => {
  mode = 'drop'
  const today = spend.summary().today
  await assert.rejects(core.startGeneration({ ...base, prompt: 'terceiro pedido' }))
  assert.equal(spend.summary().today, Math.round((today + 0.25) * 100) / 100)
  assert.ok(spend.readLedger().some((e) => e.uncertain))
})

test('acima do limite por vídeo nada é enviado', async () => {
  mode = 'ok'
  const before = submits
  await assert.rejects(core.startGeneration({ ...base, prompt: 'longo', duration: 45, resolution: '1080p' }), /limite por vídeo/)
  assert.equal(submits, before)
})
