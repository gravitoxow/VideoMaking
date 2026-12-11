// Ponte com a API local do Vite (vite.config.ts): vídeos gerados pela CLI/Claude e a chave compartilhada.

export interface ExternalVideo {
  id: string
  job_id: string
  file: string
  created_at: string
  title?: string | null
  model?: string
  prompt?: string
  original_request?: string | null
  duration?: number | null
  resolution?: string | null
  aspect_ratio?: string | null
  audio?: boolean | null
  seed?: number | null
  task?: string
  references?: string[]
  first_frame?: string | null
  last_frame?: string | null
  cost?: number | null
  source?: string
  signed_url?: string | null
  expires_at?: number | null
}

export const fileUrl = (v: ExternalVideo) => `/local-api/outputs/file/${encodeURIComponent(v.file)}`

export async function fetchExternal(): Promise<ExternalVideo[] | null> {
  try {
    const r = await fetch('/local-api/outputs')
    if (!r.ok) return null
    return (await r.json()) as ExternalVideo[]
  } catch {
    return null
  }
}

export async function shareKey(apiKey: string): Promise<boolean> {
  try {
    const r = await fetch('/local-api/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    })
    return r.ok
  } catch {
    return false
  }
}

export async function localStatus(): Promise<{ hasKey: boolean } | null> {
  try {
    const r = await fetch('/local-api/status')
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

export interface SpendSummary {
  today: number
  daily: number
  perVideo: number
  confirmAbove: number
  remaining: number
}

export async function getSpend(): Promise<SpendSummary | null> {
  try {
    const r = await fetch('/local-api/spend')
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

/** Confere limites antes de gastar. Retorna mensagem de erro, ou null se pode seguir (ou se a API local não existe). */
export async function checkSpend(usd: number | null, count = 1): Promise<string | null> {
  try {
    const r = await fetch('/local-api/spend/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usd, count }),
    })
    if (r.status === 409) return ((await r.json()) as { error: string }).error
    return null
  } catch {
    return null
  }
}

export async function recordSpend(usd: number | null, job_id: string, model: string) {
  try {
    await fetch('/local-api/spend/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usd, job_id, model }),
    })
  } catch {
    /* sem API local */
  }
}

export async function saveLimits(l: { daily: number; perVideo: number; confirmAbove: number }): Promise<SpendSummary | null> {
  try {
    const r = await fetch('/local-api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(l),
    })
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}
