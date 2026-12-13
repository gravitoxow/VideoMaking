export interface Limits { daily: number; perVideo: number; confirmAbove: number }
export interface LedgerEntry {
  at: number
  usd: number | null
  id?: string
  job_id?: string
  source?: string
  hash?: string | null
  model?: string
  pending?: boolean
  uncertain?: boolean
  settled?: boolean
  estimate?: number | null
}
export const DEFAULT_LIMITS: Limits
export function limits(): Limits
export function summary(): Limits & { today: number; remaining: number; unknownToday: number }
export function checkBudget(usd: number | null, count?: number): void
export function recordSpend(entry: { usd: number | null; job_id?: string; source?: string; hash?: string; model?: string }): void
export function reserve(o?: { usd?: number | null; count?: number; hash?: string | null; model?: string; source?: string }): string
export function commitReservation(id: string, jobId: string): boolean
export function releaseReservation(id: string): boolean
export function markReservationUncertain(id: string, why?: string): boolean
export function settleSpend(jobId: string, usd: number): boolean
export function withLedgerLock<T>(fn: () => T): T
export function spentToday(): number
export function readLedger(): LedgerEntry[]
export function requestHash(body: Record<string, unknown>): string
export function recentDuplicate(hash: string, withinMs?: number): LedgerEntry | undefined
