// Controle de gastos compartilhado (app, CLI, Claude e Estúdio). Guarda um registro local
// de cada envio pago em outputs/.spend.json e aplica limites definidos em .env.local:
//   VM_DAILY_LIMIT_USD        limite por dia (padrão 10)
//   VM_MAX_PER_VIDEO_USD      limite por vídeo (padrão 5)
//   VM_CONFIRM_ABOVE_USD      acima disso o Claude precisa da sua confirmação (padrão 2)
//
// Desde a 0.4.0:
//  - O registro é gravado de forma atômica e com trava entre processos (o app, o MCP do Claude e a CLI
//    são processos diferentes e escreviam o mesmo arquivo ao mesmo tempo). Antes, um arquivo corrompido
//    era lido como "vazio" e o gasto do dia voltava a $0, desligando o limite diário.
//  - Reserva antes de enviar: o valor entra no registro ANTES do envio (reserve) e é confirmado com o job_id
//    depois (commit). Dois envios em paralelo não passam mais juntos pelo limite.
//  - Custo real: quando o vídeo termina, o valor estimado é trocado pelo custo que a OpenRouter cobrou (settle).
import { ENV_PATH, OUTPUTS_DIR } from './paths.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readEnvFile } from './env.mjs'

const OUTPUTS = OUTPUTS_DIR
const LEDGER = join(OUTPUTS, '.spend.json')
const LOCK = join(OUTPUTS, '.spend.lock')

export const DEFAULT_LIMITS = { daily: 10, perVideo: 5, confirmAbove: 2 }

function num(v, d) {
  const n = parseFloat(v)
  return Number.isFinite(n) && n >= 0 ? n : d
}

export function limits() {
  const env = { ...readEnvFile(ENV_PATH), ...process.env }
  return {
    daily: num(env.VM_DAILY_LIMIT_USD, DEFAULT_LIMITS.daily),
    perVideo: num(env.VM_MAX_PER_VIDEO_USD, DEFAULT_LIMITS.perVideo),
    confirmAbove: num(env.VM_CONFIRM_ABOVE_USD, DEFAULT_LIMITS.confirmAbove),
  }
}

// ---------------- trava entre processos ----------------

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Executa fn com a trava do registro (mkdir é atômico em todos os sistemas). Trava velha (>10 s) é descartada. */
export function withLedgerLock(fn) {
  mkdirSync(OUTPUTS, { recursive: true })
  const deadline = Date.now() + 5000
  for (;;) {
    try {
      mkdirSync(LOCK)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      let stale = Date.now() > deadline
      try {
        stale ||= Date.now() - statSync(LOCK).mtimeMs > 10_000
      } catch {
        /* sumiu entre as chamadas: tenta de novo */
      }
      if (stale) rmSync(LOCK, { recursive: true, force: true })
      else sleepSync(15)
    }
  }
  try {
    return fn()
  } finally {
    rmSync(LOCK, { recursive: true, force: true })
  }
}

// ---------------- registro ----------------

export function readLedger() {
  if (!existsSync(LEDGER)) return []
  let txt = ''
  try {
    txt = readFileSync(LEDGER, 'utf8')
    const list = JSON.parse(txt)
    return Array.isArray(list) ? list : []
  } catch {
    // Arquivo estragado: guarda uma cópia para análise e tenta o backup. Nunca zera em silêncio.
    try {
      copyFileSync(LEDGER, `${LEDGER}.corrompido-${Date.now()}`)
    } catch {
      /* ignora */
    }
    try {
      const bak = JSON.parse(readFileSync(`${LEDGER}.bak`, 'utf8'))
      if (Array.isArray(bak)) return bak
    } catch {
      /* sem backup */
    }
    return []
  }
}

function writeLedger(list) {
  mkdirSync(OUTPUTS, { recursive: true })
  // guarda só os últimos 30 dias
  const cutoff = Date.now() - 30 * 86400_000
  const body = JSON.stringify(list.filter((e) => e.at >= cutoff), null, 1)
  const tmp = `${LEDGER}.tmp`
  writeFileSync(tmp, body)
  if (existsSync(LEDGER)) {
    try {
      copyFileSync(LEDGER, `${LEDGER}.bak`)
    } catch {
      /* ignora */
    }
  }
  renameSync(tmp, LEDGER)
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

const todayOf = (list) => {
  const t0 = startOfToday()
  return list.filter((e) => e.at >= t0).reduce((a, e) => a + (Number.isFinite(e.usd) ? e.usd : 0), 0)
}

export function spentToday() {
  return todayOf(readLedger())
}

export function summary() {
  const l = limits()
  const list = readLedger()
  const today = Math.round(todayOf(list) * 100) / 100
  const t0 = startOfToday()
  const unknownToday = list.filter((e) => e.at >= t0 && e.usd == null).length
  return { today, ...l, remaining: Math.max(0, Math.round((l.daily - today) * 100) / 100), unknownToday }
}

function assertWithin(usd, count, today, l) {
  if (usd != null && !Number.isFinite(usd)) throw new Error('Estimativa de custo inválida; por segurança nada foi enviado.')
  if (usd != null && usd < 0) throw new Error('Estimativa de custo negativa; por segurança nada foi enviado.')
  const n = Math.max(1, Number(count) || 1)
  if (usd != null && usd / n > l.perVideo + 1e-9)
    throw new Error(
      `Custo estimado de $${usd.toFixed(2)} passa do limite por vídeo ($${l.perVideo.toFixed(2)}). Diminua duração/resolução ou aumente VM_MAX_PER_VIDEO_USD nas configurações.`,
    )
  if (today > l.daily + 1e-9)
    throw new Error(`Limite diário atingido: hoje já foram ~$${today.toFixed(2)} de $${l.daily.toFixed(2)}. Aumente o limite nas configurações se quiser continuar.`)
  if (usd != null && today + usd > l.daily + 1e-9)
    throw new Error(
      `Limite diário atingido: hoje já foram ~$${today.toFixed(2)} de $${l.daily.toFixed(2)}; este pedido custaria ~$${usd.toFixed(2)}. Aumente o limite nas configurações se quiser continuar.`,
    )
}

/**
 * Lança erro se o pedido estourar o limite por vídeo ou o limite diário. usd null = preço desconhecido
 * (aí só barra se o dia já passou do limite). count = quantos vídeos o valor soma.
 */
export function checkBudget(usd, count = 1) {
  assertWithin(usd, count, spentToday(), limits())
}

export function recordSpend(entry) {
  return withLedgerLock(() => {
    const list = readLedger()
    if (entry.job_id && list.some((e) => e.job_id === entry.job_id)) return
    list.push({ at: Date.now(), ...entry, usd: Number.isFinite(entry.usd) ? entry.usd : null })
    writeLedger(list)
  })
}

/**
 * Reserva o valor ANTES de enviar (confere os limites e grava na mesma trava).
 * Recusa também o mesmo pedido que já está sendo enviado agora por outro processo/clique.
 * Devolve o id da reserva para commitReservation/releaseReservation.
 */
export function reserve({ usd = null, count = 1, hash = null, model = '', source = 'app' } = {}) {
  return withLedgerLock(() => {
    const list = readLedger()
    if (hash && list.some((e) => e.pending && e.hash === hash && Date.now() - e.at < 2 * 60_000))
      throw new Error('Este mesmo pedido já está sendo enviado agora. Espere ele aparecer antes de tentar de novo.')
    assertWithin(usd, count, todayOf(list), limits())
    const id = `res-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
    list.push({ at: Date.now(), id, usd: Number.isFinite(usd) ? usd : null, hash, model, source, pending: true })
    writeLedger(list)
    return id
  })
}

function updateEntry(pred, patch) {
  return withLedgerLock(() => {
    const list = readLedger()
    const e = list.find(pred)
    if (!e) return false
    Object.assign(e, typeof patch === 'function' ? patch(e) : patch)
    writeLedger(list)
    return true
  })
}

/** O envio deu certo: a reserva vira gasto do job. */
export function commitReservation(id, jobId) {
  if (!id) return false
  return updateEntry((e) => e.id === id, { job_id: String(jobId), pending: false })
}

/** O envio foi recusado pela OpenRouter (nada foi criado): devolve a reserva. */
export function releaseReservation(id) {
  if (!id) return false
  return withLedgerLock(() => {
    const list = readLedger()
    const next = list.filter((e) => e.id !== id)
    if (next.length === list.length) return false
    writeLedger(next)
    return true
  })
}

/** O envio caiu no meio (sem resposta): não sabemos se foi criado, então a reserva continua contando. */
export function markReservationUncertain(id, why = '') {
  if (!id) return false
  return updateEntry((e) => e.id === id, { pending: false, uncertain: true, note: String(why).slice(0, 200) })
}

/** Troca a estimativa pelo custo real cobrado (quando a OpenRouter informa). */
export function settleSpend(jobId, usd) {
  if (!jobId || !Number.isFinite(usd) || usd < 0) return false
  return updateEntry(
    (e) => e.job_id === String(jobId),
    (e) => ({ estimate: e.estimate ?? e.usd ?? null, usd, settled: true }),
  )
}

/** Impressão digital do pedido (sem seed) para detectar envios duplicados. */
export function requestHash(body) {
  const { seed: _seed, ...rest } = body
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 24)
}

export function recentDuplicate(hash, withinMs = 15 * 60_000) {
  const since = Date.now() - withinMs
  return readLedger()
    .filter((e) => e.hash === hash && e.at >= since && e.job_id)
    .pop()
}
