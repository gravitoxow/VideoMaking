// Cliente mínimo da API de vídeo da OpenRouter.
// Docs: https://openrouter.ai/docs/guides/overview/multimodal/video-generation

export const DEFAULT_BASE_URL = '/openrouter/api/v1'

export interface ContentPart {
  type: 'image_url' | 'video_url' | 'audio_url'
  image_url?: { url: string }
  video_url?: { url: string }
  audio_url?: { url: string }
}

export interface VideoRequest {
  model: string
  prompt?: string
  duration?: number
  resolution?: string
  aspect_ratio?: string
  quality?: string
  seed?: number
  generate_audio?: boolean
  frame_images?: (ContentPart & { frame_type: 'first_frame' | 'last_frame' })[]
  input_references?: ContentPart[]
  upscale_factor?: number
  creativity?: number
  previous_job_id?: string
  task?: 'generate' | 'edit' | 'extend'
  provider?: Record<string, unknown>
}

export type JobStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'expired'

export interface VideoJob {
  id: string
  generation_id?: string
  status: JobStatus
  status_detail?: string
  progress?: number
  polling_url?: string
  urls?: string[]
  unsigned_urls?: string[]
  expires_at?: number
  error?: string
  usage?: { cost?: number; is_byok?: boolean }
}

export class OpenRouterError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export class OpenRouterClient {
  apiKey: string
  baseUrl: string
  constructor(apiKey: string, baseUrl = DEFAULT_BASE_URL) {
    this.apiKey = apiKey
    this.baseUrl = baseUrl.replace(/\/$/, '')
  }

  private headers(json = true): HeadersInit {
    const h: Record<string, string> = { 'X-Title': 'VideoMaking' }
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`
    if (json) h['Content-Type'] = 'application/json'
    return h
  }

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers: { ...this.headers(), ...(init.headers ?? {}) } })
    if (!res.ok) throw new OpenRouterError(await errorText(res), res.status)
    return res.json() as Promise<T>
  }

  /** Valida a chave e devolve uso/limite. */
  keyInfo() {
    return this.req<{ data: { label?: string; usage?: number; limit?: number | null; limit_remaining?: number | null } }>('/key')
  }

  credits() {
    return this.req<{ data: { total_credits: number; total_usage: number } }>('/credits')
  }

  listVideoModels() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.req<{ data: any[] }>('/videos/models')
  }

  submit(body: VideoRequest) {
    return this.req<VideoJob>('/videos', { method: 'POST', body: JSON.stringify(body) })
  }

  poll(jobId: string) {
    return this.req<VideoJob>(`/videos/${encodeURIComponent(jobId)}`)
  }

  async download(jobId: string, index = 0): Promise<Blob> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await fetch(`${this.baseUrl}/videos/${encodeURIComponent(jobId)}/content?index=${index}`, {
        headers: this.headers(false),
      })
      if (res.ok) return res.blob()
      if (res.status === 409 || res.status >= 500) {
        await sleep(2500 * (attempt + 1))
        continue
      }
      throw new OpenRouterError(await errorText(res), res.status)
    }
    throw new OpenRouterError('O vídeo não ficou disponível para download a tempo.', 504)
  }
}

function paymentText(source?: string, wait?: string | null) {
  if (source === 'openrouter_in_flight_budget')
    return `402: a OpenRouter segurou o pedido porque os vídeos em andamento já reservam o seu saldo. Espere ${wait ? `${wait} s` : 'eles terminarem'} e tente de novo. Nada foi cobrado.`
  if (source === 'openrouter_key_limit') return '402: o limite de gasto desta chave acabou. Aumente em openrouter.ai/settings/keys. Nada foi cobrado.'
  return '402: saldo insuficiente na OpenRouter para este pedido (ela exige uma folga acima do preço). Adicione créditos ou diminua a duração/resolução. Nada foi cobrado.'
}

async function errorText(res: Response): Promise<string> {
  const txt = await res.text().catch(() => '')
  try {
    const j = JSON.parse(txt)
    if (res.status === 402) return paymentText(j?.error?.metadata?.limit_source, res.headers.get('retry-after'))
    const msg = j?.error?.message ?? j?.message ?? j?.error
    if (msg) return `${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`
  } catch {
    /* texto puro */
  }
  if (res.status === 401) return '401: chave de API inválida.'
  if (res.status === 402) return paymentText()
  return `${res.status}: ${txt.slice(0, 300) || res.statusText}`
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
