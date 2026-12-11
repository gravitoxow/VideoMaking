export interface Limits { daily: number; perVideo: number; confirmAbove: number }
export const DEFAULT_LIMITS: Limits
export function limits(): Limits
export function summary(): Limits & { today: number; remaining: number }
export function checkBudget(usd: number | null, count?: number): void
export function recordSpend(entry: { usd: number | null; job_id?: string; source?: string; hash?: string; model?: string }): void
export function spentToday(): number
export function readLedger(): { at: number; usd: number | null; job_id?: string; source?: string; hash?: string }[]
export function requestHash(body: Record<string, unknown>): string
export function recentDuplicate(hash: string, withinMs?: number): { at: number; job_id?: string } | undefined
