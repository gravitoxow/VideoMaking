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
