import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
process.env.VM_DAILY_LIMIT_USD = '3'
process.env.VM_MAX_PER_VIDEO_USD = '2'
const s = await import('../tools/lib/spend.mjs')
const LEDGER = join(dir, 'outputs', '.spend.json')

const reset = () => writeFileSync(LEDGER, '[]')
mkdirSync(join(dir, 'outputs'), { recursive: true })

test('limite por vídeo e diário', () => {
  reset()
  assert.throws(() => s.checkBudget(2.5), /limite por vídeo/)
  s.checkBudget(2)
  s.recordSpend({ usd: 2, job_id: 'a' })
  assert.throws(() => s.checkBudget(1.5), /Limite diário/)
  s.checkBudget(1)
})

test('estimativa inválida (NaN, negativa) nunca passa', () => {
  reset()
  assert.throws(() => s.checkBudget(NaN), /inválida/)
  assert.throws(() => s.checkBudget(-1), /negativa/)
})

test('preço desconhecido só barra quando o dia já estourou', () => {
  reset()
  s.checkBudget(null)
  s.recordSpend({ usd: 3.5, job_id: 'b' })
  assert.throws(() => s.checkBudget(null), /Limite diário/)
})

test('reserva conta no dia na hora: dois envios em paralelo não furam o limite', () => {
  reset()
  const r1 = s.reserve({ usd: 2, hash: 'h1' })
  assert.ok(r1)
  assert.throws(() => s.reserve({ usd: 2, hash: 'h2' }), /Limite diário/)
  assert.equal(s.summary().today, 2)
  assert.ok(s.commitReservation(r1, 'job-1'))
  const e = s.readLedger().find((x) => x.id === r1)
  assert.equal(e.job_id, 'job-1')
  assert.equal(e.pending, false)
})

test('o mesmo pedido em andamento é recusado; devolver a reserva libera o valor', () => {
  reset()
  const r = s.reserve({ usd: 1, hash: 'igual' })
  assert.throws(() => s.reserve({ usd: 1, hash: 'igual' }), /já está sendo enviado/)
  assert.ok(s.releaseReservation(r))
  assert.equal(s.summary().today, 0)
  s.reserve({ usd: 1, hash: 'igual' })
})

test('conexão caiu no envio: a reserva continua contando', () => {
  reset()
  const r = s.reserve({ usd: 1.5 })
  s.markReservationUncertain(r, 'fetch failed')
  assert.equal(s.summary().today, 1.5)
  assert.equal(s.readLedger()[0].uncertain, true)
})

test('custo real substitui a estimativa', () => {
  reset()
  const r = s.reserve({ usd: 1 })
  s.commitReservation(r, 'job-x')
  assert.ok(s.settleSpend('job-x', 0.42))
  const e = s.readLedger()[0]
  assert.equal(e.usd, 0.42)
  assert.equal(e.estimate, 1)
  assert.equal(s.summary().today, 0.42)
  assert.equal(s.settleSpend('job-x', NaN), false)
})

test('duplicado recente só vale para envios com job_id', () => {
  reset()
  const r = s.reserve({ usd: 0.5, hash: 'dup' })
  assert.equal(s.recentDuplicate('dup'), undefined)
  s.commitReservation(r, 'job-d')
  assert.equal(s.recentDuplicate('dup').job_id, 'job-d')
})

test('registro corrompido NÃO zera o gasto do dia (usa o backup)', () => {
  reset()
  s.recordSpend({ usd: 1, job_id: 'c1' })
  s.recordSpend({ usd: 1, job_id: 'c2' }) // agora o .bak tem c1
  writeFileSync(LEDGER, '[{"at": 1, "usd": 1, "job_') // arquivo cortado no meio
  assert.ok(s.summary().today >= 1)
  assert.ok(readdirSync(join(dir, 'outputs')).some((f) => f.includes('corrompido')))
})

test('trava velha (processo que morreu) é descartada', () => {
  reset()
  const lock = join(dir, 'outputs', '.spend.lock')
  mkdirSync(lock)
  const old = (Date.now() - 60_000) / 1000
  utimesSync(lock, old, old)
  s.recordSpend({ usd: 0.1, job_id: 'depois-da-trava' })
  assert.ok(!existsSync(lock))
  assert.ok(s.readLedger().some((e) => e.job_id === 'depois-da-trava'))
})

test('vários processos ao mesmo tempo (app + Claude + CLI): nenhum gasto se perde e o limite vale', async () => {
  reset()
  const { spawn } = await import('node:child_process')
  const code = `const s = await import(${JSON.stringify(new URL('../tools/lib/spend.mjs', import.meta.url).href)}); try { s.reserve({ usd: 1 }); console.log('ok') } catch (e) { console.log('barrado') }`
  const env = { ...process.env, VM_DAILY_LIMIT_USD: '5', VM_MAX_PER_VIDEO_USD: '5' }
  const runs = await Promise.all(
    Array.from({ length: 8 }, () => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', code], { env })
      let out = ''
      p.stdout.on('data', (d) => (out += d))
      p.on('error', reject)
      p.on('close', () => resolve(out.trim()))
    })),
  )
  assert.equal(runs.filter((r) => r === 'ok').length, 5)
  assert.equal(runs.filter((r) => r === 'barrado').length, 3)
  assert.equal(s.readLedger().length, 5)
})
