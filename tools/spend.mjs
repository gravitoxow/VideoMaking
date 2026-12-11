// Controle de gastos compartilhado (app, CLI e Claude). Guarda um registro local
// de cada vídeo enviado em outputs/.spend.json e aplica limites definidos em .env.local:
//   VM_DAILY_LIMIT_USD        limite por dia (padrão 10)
//   VM_MAX_PER_VIDEO_USD      limite por vídeo (padrão 5)
//   VM_CONFIRM_ABOVE_USD      acima disso o Claude precisa da sua confirmação (padrão 2)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUTS = join(ROOT, 'outputs')
const LEDGER = join(OUTPUTS, '.spend.json')
const ENV_FILE = join(ROOT, '.env.local')

export const DEFAULT_LIMITS = { daily: 10, perVideo: 5, confirmAbove: 2 }

function readEnv() {
  if (!existsSync(ENV_FILE)) return {}
  const out = {}
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

function num(v, d) {
  const n = parseFloat(v)
  return Number.isFinite(n) && n >= 0 ? n : d
}

export function limits() {
  const env = { ...readEnv(), ...process.env }
  return {
    daily: num(env.VM_DAILY_LIMIT_USD, DEFAULT_LIMITS.daily),
    perVideo: num(env.VM_MAX_PER_VIDEO_USD, DEFAULT_LIMITS.perVideo),
    confirmAbove: num(env.VM_CONFIRM_ABOVE_USD, DEFAULT_LIMITS.confirmAbove),
  }
}

export function readLedger() {
  try {
    return JSON.parse(readFileSync(LEDGER, 'utf8'))
  } catch {
    return []
  }
}

function writeLedger(list) {
  mkdirSync(OUTPUTS, { recursive: true })
  // guarda só os últimos 30 dias
  const cutoff = Date.now() - 30 * 86400_000
  writeFileSync(LEDGER, JSON.stringify(list.filter((e) => e.at >= cutoff), null, 1))
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function spentToday() {
  const t0 = startOfToday()
  return readLedger()
    .filter((e) => e.at >= t0)
    .reduce((a, e) => a + (e.usd ?? 0), 0)
}

export function summary() {
  const l = limits()
  const today = Math.round(spentToday() * 100) / 100
  return { today, ...l, remaining: Math.max(0, Math.round((l.daily - today) * 100) / 100) }
}

/** Lança erro se o vídeo estourar o limite por vídeo ou o limite diário. usd null = preço desconhecido. */
export function checkBudget(usd, count = 1) {
  const l = limits()
  if (usd != null && usd / count > l.perVideo + 1e-9)
    throw new Error(
      `Custo estimado de $${usd.toFixed(2)} passa do limite por vídeo ($${l.perVideo.toFixed(2)}). Diminua duração/resolução ou aumente VM_MAX_PER_VIDEO_USD nas configurações.`,
    )
  const today = spentToday()
  if (usd != null && today + usd > l.daily + 1e-9)
    throw new Error(
      `Limite diário atingido: hoje já foram ~$${today.toFixed(2)} de $${l.daily.toFixed(2)}; este vídeo custaria ~$${usd.toFixed(2)}. Aumente o limite nas configurações se quiser continuar.`,
    )
}

export function recordSpend(entry) {
  const list = readLedger()
  if (entry.job_id && list.some((e) => e.job_id === entry.job_id)) return
  list.push({ at: Date.now(), ...entry })
  writeLedger(list)
}

/** Impressão digital do pedido (sem seed) para detectar envios duplicados. */
export function requestHash(body) {
  const { seed: _seed, ...rest } = body
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 24)
}

export function recentDuplicate(hash, withinMs = 15 * 60_000) {
  const since = Date.now() - withinMs
  return readLedger()
    .filter((e) => e.hash === hash && e.at >= since)
    .pop()
}
