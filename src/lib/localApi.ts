// Ponte com a API local (tools/lib/localApi.mjs): vídeos gerados pela CLI/Claude, chave compartilhada e controle de gastos.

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
  /** envios de hoje com preço desconhecido (ainda sem custo real) */
  unknownToday?: number
}

export async function getSpend(): Promise<SpendSummary | null> {
  try {
    const r = await fetch('/local-api/spend')
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

/** true quando a resposta NÃO é da API local (site hospedado sem o servidor do app: volta o index.html ou 404). */
async function noLocalApi(r: Response) {
  if (r.status === 404) return true
  return !(r.headers.get('content-type') ?? '').includes('application/json')
}

/**
 * Confere limites antes de gastar. Retorna mensagem de erro, ou null se pode seguir.
 * Desde a 0.4.0 "falha fechado": se a API local existe mas não respondeu direito, NÃO libera o envio
 * (antes qualquer erro liberava, e o limite diário deixava de valer). Sem API local (site hospedado) segue
 * só com a confirmação de custo, como antes.
 */
export async function checkSpend(usd: number | null, count = 1): Promise<string | null> {
  try {
    const r = await post('/local-api/spend/check', { usd, count })
    if (r.ok) return null
    if (r.status === 409) return ((await r.json()) as { error: string }).error
    if (await noLocalApi(r)) return null
    return `Não consegui conferir os limites de gasto (erro ${r.status}). Por segurança nada foi enviado; tente de novo.`
  } catch {
    return 'Não consegui falar com o servidor do app para conferir os limites de gasto. Por segurança nada foi enviado.'
  }
}

export type Reservation = { ok: true; id: string | null } | { ok: false; error: string }

/** Reserva o valor no registro de gastos ANTES de enviar (mesma trava do Claude e da CLI). */
export async function reserveSpend(usd: number | null, model: string): Promise<Reservation> {
  try {
    const r = await post('/local-api/spend/reserve', { usd, model })
    if (r.ok) return { ok: true, id: ((await r.json()) as { reservation: string }).reservation }
    if (r.status === 409) return { ok: false, error: ((await r.json()) as { error: string }).error }
    if (await noLocalApi(r)) return { ok: true, id: null }
    return { ok: false, error: `Não consegui reservar o valor no controle de gastos (erro ${r.status}). Nada foi enviado.` }
  } catch {
    return { ok: false, error: 'Não consegui falar com o servidor do app para reservar o valor. Por segurança nada foi enviado.' }
  }
}

async function quiet(path: string, body: unknown) {
  try {
    await post(path, body)
  } catch {
    /* sem API local */
  }
}

/** Envio aceito: a reserva vira o gasto deste job. */
export const commitSpend = (reservation: string | null, job_id: string) => reservation && quiet('/local-api/spend/commit', { reservation, job_id })
/** A OpenRouter recusou o pedido (nada foi criado): devolve a reserva. */
export const releaseSpend = (reservation: string | null) => reservation && quiet('/local-api/spend/release', { reservation })
/** A conexão caiu no envio: o vídeo pode existir, a reserva continua contando. */
export const uncertainSpend = (reservation: string | null, reason: string) => reservation && quiet('/local-api/spend/uncertain', { reservation, reason })
/** Troca a estimativa pelo custo real cobrado. */
export const settleSpend = (job_id: string, usd: number | undefined) => usd != null && Number.isFinite(usd) && quiet('/local-api/spend/settle', { job_id, usd })

export interface DirectRequest {
  prompt: string
  model: string
  duration: number
  aspectRatio?: string
  audio: boolean
  firstFrame: boolean
  lastFrame: boolean
  task: string
  references: { name: string; kind: string }[]
}

async function answer<T>(r: Response): Promise<T> {
  if (await noLocalApi(r)) throw new Error('Isto só funciona no app instalado (ou com npm run dev).')
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`)
  return j as T
}

/** Reescreve o prompt como direção de cena. Usa créditos (uma chamada de texto). */
export const directPrompt = async (body: DirectRequest) => answer<{ text: string; cost: number; model: string }>(await post('/local-api/direct', body))

/** Cria uma cópia do vídeo com o acabamento de cinema, feita no computador. */
export async function finishVideo(src: string, title: string): Promise<ExternalVideo> {
  const file = await fetch(src)
  if (!file.ok) throw new Error('Não consegui abrir este vídeo.')
  return answer(await fetch(`/local-api/finish?title=${encodeURIComponent(title.slice(0, 80))}`, { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: await file.blob() }))
}

export interface Balance {
  /** US$ restantes; null quando a OpenRouter não informa */
  usd: number | null
  source: 'credits' | 'key' | 'unknown'
}

export async function getBalance(refresh = false): Promise<Balance | null> {
  try {
    const r = await fetch(`/local-api/balance${refresh ? '?refresh' : ''}`)
    return r.ok && !(await noLocalApi(r)) ? await r.json() : null
  } catch {
    return null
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
