// Núcleo compartilhado pela CLI e pelo servidor MCP: chave, referências locais,
// envio do job para a OpenRouter, acompanhamento e gravação do vídeo em outputs/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { APP_ROOT, ENV_PATH, OUTPUTS_DIR } from './paths.mjs'
import { readEnvFile, writeEnvValue } from './env.mjs'
import { commitReservation, markReservationUncertain, recentDuplicate, recordSpend, releaseReservation, requestHash, reserve, settleSpend } from './spend.mjs'

export const ROOT = APP_ROOT
export const OUTPUTS = OUTPUTS_DIR
export const ENV_FILE = ENV_PATH

// ---------------- configuração ----------------

// Leitura/gravação do .env.local ficam em env.mjs (uma cópia só, com proteção contra quebra de linha).
export { readEnvFile, writeEnvValue }

export function config() {
  const env = { ...readEnvFile(), ...process.env }
  return {
    apiKey: env.OPENROUTER_API_KEY ?? '',
    baseUrl: (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
    defaultModel: env.VM_DEFAULT_MODEL || 'alibaba/happywan',
    promptModel: env.VM_PROMPT_MODEL || 'openrouter/auto',
  }
}

function requireKey() {
  const c = config()
  if (!c.apiKey)
    throw new Error(
      'Chave da OpenRouter não configurada. Salve a chave no app (Configurações) ou rode: npm run vm -- chave sk-or-v1-...',
    )
  return c
}

async function api(path, init = {}) {
  const c = requireKey()
  const res = await fetch(`${c.baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${c.apiKey}`,
      'X-Title': 'VideoMaking',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    let msg = txt
    try {
      const j = JSON.parse(txt)
      msg = j?.error?.message ?? j?.message ?? txt
    } catch {
      /* texto */
    }
    const err = new Error(`OpenRouter ${res.status}: ${String(msg).slice(0, 500)}`)
    err.status = res.status
    throw err
  }
  return res
}

// ---------------- modelos ----------------

export const HAPPYWAN = {
  id: 'alibaba/happywan',
  name: 'HappyWan',
  durations: { min: 1, max: 45 },
  resolutions: ['480p', '720p', '1080p'],
  aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  frameImages: ['first_frame', 'last_frame'],
  references: { image: 50, video: 10, audio: 10 },
  audio: true,
  tasks: ['generate', 'edit', 'extend'],
  pricePerSecond: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
}

export async function listModels() {
  try {
    const res = await api('/videos/models')
    const j = await res.json()
    return j.data.map((m) => ({
      id: m.id,
      name: m.name,
      durations: m.supported_durations ?? null,
      resolutions: m.supported_resolutions ?? null,
      aspect_ratios: m.supported_aspect_ratios ?? null,
      frame_images: m.supported_frame_images ?? null,
      generate_audio: m.generate_audio ?? null,
      input_modalities: (m.input_modalities ?? []).map((i) => i.type),
      pricing: m.pricing_skus ?? null,
    }))
  } catch (e) {
    return [{ ...HAPPYWAN, note: `Lista embutida (falha ao consultar a API: ${e.message})` }]
  }
}

/** Estimativa em US$. null = preço desconhecido para esse modelo. */
export function estimateCost(resolution, seconds, modelId = HAPPYWAN.id) {
  const s = seconds ?? 5
  if (modelId === 'alibaba/happywan-prime') return Math.round(0.068 * s * 100) / 100
  if (modelId !== HAPPYWAN.id) return null
  const rate = HAPPYWAN.pricePerSecond[resolution ?? '720p'] ?? 0.1
  return Math.round(rate * s * 100) / 100
}

/**
 * Único ponto que envia um job pago (CLI, Claude e Estúdio). Aplica: limite por vídeo, limite diário e bloqueio de
 * pedido duplicado (mesmo pedido nos últimos 15 min). Nunca tenta reenviar sozinho.
 * Desde a 0.4.0 o valor é RESERVADO no registro antes do envio (dois envios em paralelo não furam o limite)
 * e só é devolvido se a OpenRouter recusar o pedido (nada foi criado).
 */
export async function startGeneration(o, { force = false } = {}) {
  const body = buildRequest(o)
  const estimate = o.estimate !== undefined ? o.estimate : estimateCost(body.resolution, body.duration, body.model)
  const hash = requestHash(body)
  if (!force) {
    const dup = recentDuplicate(hash)
    if (dup?.job_id) return { duplicateOf: dup.job_id, body, estimate }
  }
  const reservation = reserve({ usd: estimate, hash, model: body.model, source: o.source ?? 'cli' })
  let job
  try {
    job = await submit(body)
  } catch (e) {
    // Resposta de erro da OpenRouter = o job não foi criado. Sem resposta (rede caiu) = pode ter sido criado.
    if (e?.status) releaseReservation(reservation)
    else markReservationUncertain(reservation, e?.message)
    throw e
  }
  if (!job?.id) {
    markReservationUncertain(reservation, 'resposta sem id de job')
    throw new Error('A OpenRouter respondeu sem o id do job. Confira em openrouter.ai/activity antes de tentar de novo.')
  }
  commitReservation(reservation, job.id)
  return { job, body, estimate }
}

/** Registra no controle de gastos global um custo que não vem de vídeo (imagens do Estúdio, por ex.). */
export function recordSpendFor(usd, jobId, model) {
  recordSpend({ usd, job_id: jobId, source: 'studio', model })
}

// ---------------- referências ----------------

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
}

export function kindOf(pathOrUrl) {
  const clean = pathOrUrl.split('?')[0].toLowerCase()
  const mime = MIME[extname(clean)]
  if (pathOrUrl.startsWith('data:')) return pathOrUrl.slice(5).split('/')[0]
  return mime ? mime.split('/')[0] : null
}

/** Caminho local -> data URL; http(s)/data -> como está. */
export function toUrl(input) {
  if (/^(https?:|data:)/i.test(input)) return input
  const p = resolve(input)
  if (!existsSync(p)) throw new Error(`Arquivo não encontrado: ${input}`)
  const mime = MIME[extname(p).toLowerCase()]
  if (!mime) throw new Error(`Tipo de arquivo não suportado: ${input}`)
  return `data:${mime};base64,${readFileSync(p).toString('base64')}`
}

function part(kind, url) {
  if (kind === 'image') return { type: 'image_url', image_url: { url } }
  if (kind === 'video') return { type: 'video_url', video_url: { url } }
  if (kind === 'audio') return { type: 'audio_url', audio_url: { url } }
  throw new Error(`Tipo de referência desconhecido: ${kind}`)
}

// ---------------- geração ----------------

/**
 * @param {object} o
 * @param {string} o.prompt
 * @param {string} [o.model]
 * @param {number} [o.duration]
 * @param {string} [o.resolution]
 * @param {string} [o.aspectRatio]
 * @param {boolean} [o.audio]
 * @param {number} [o.seed]
 * @param {string} [o.firstFrame]
 * @param {string} [o.lastFrame]
 * @param {{path:string, kind?:string}[]|string[]} [o.references]
 * @param {'generate'|'edit'|'extend'} [o.task]
 * @param {string} [o.previousJobId]
 * @param {object} [o.providerOptions]
 */
export function buildRequest(o) {
  const c = config()
  const model = o.model || c.defaultModel
  const body = { model }
  if (o.prompt) body.prompt = o.prompt
  if (o.duration != null) body.duration = Math.round(o.duration)
  if (o.resolution) body.resolution = o.resolution
  if (o.aspectRatio && !o.firstFrame) body.aspect_ratio = o.aspectRatio
  if (o.audio != null) body.generate_audio = !!o.audio
  body.seed = o.seed ?? Math.floor(Math.random() * 2_147_483_647)

  const frames = []
  if (o.firstFrame) frames.push({ ...part('image', toUrl(o.firstFrame)), frame_type: 'first_frame' })
  if (o.lastFrame) frames.push({ ...part('image', toUrl(o.lastFrame)), frame_type: 'last_frame' })
  if (frames.length) body.frame_images = frames

  const refs = (o.references ?? []).map((r) => (typeof r === 'string' ? { path: r } : r))
  if (refs.length) {
    body.input_references = refs.map((r) => {
      const kind = r.kind || kindOf(r.path)
      if (!kind) throw new Error(`Não sei se "${r.path}" é imagem, vídeo ou áudio. Informe o tipo.`)
      return part(kind, toUrl(r.path))
    })
  }
  if (o.task && o.task !== 'generate') {
    if (!o.previousJobId) throw new Error(`Para "${o.task}" é preciso informar o job_id do vídeo base.`)
    body.task = o.task
    body.previous_job_id = o.previousJobId
  }
  if (o.providerOptions && Object.keys(o.providerOptions).length) body.provider = { options: o.providerOptions }
  return body
}

export async function submit(body) {
  const res = await api('/videos', { method: 'POST', body: JSON.stringify(body) })
  return res.json()
}

export async function poll(jobId) {
  const res = await api(`/videos/${encodeURIComponent(jobId)}`)
  return res.json()
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function download(jobId, index = 0) {
  for (let i = 0; i < 8; i++) {
    try {
      const res = await api(`/videos/${encodeURIComponent(jobId)}/content?index=${index}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (e.status === 409 || (e.status ?? 0) >= 500) {
        await sleep(2500 * (i + 1))
        continue
      }
      throw e
    }
  }
  throw new Error('O vídeo não ficou disponível para download a tempo.')
}

function slug(s) {
  return (s || 'video')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'video'
}

/** Acompanha o job até terminar, baixa e salva em outputs/. */
export async function follow(jobId, meta, { onProgress, intervalMs = Number(process.env.VM_POLL_MS) || 4000, maxWaitMs = 45 * 60_000 } = {}) {
  const start = Date.now()
  let failures = 0
  while (true) {
    if (Date.now() - start > maxWaitMs) throw new Error('Tempo esgotado esperando o vídeo.')
    let job
    try {
      job = await poll(jobId)
      failures = 0
    } catch (e) {
      if (++failures > 5) throw e
      await sleep(intervalMs * failures)
      continue
    }
    if (job.status === 'completed') {
      // troca a estimativa pelo custo real no registro de gastos do dia
      if (Number.isFinite(job.usage?.cost)) settleSpend(jobId, job.usage.cost)
      const already = listOutputs(500).find((r) => r.job_id === jobId)
      if (already) return already
      onProgress?.({ status: 'downloading', progress: 100 })
      const buf = await download(jobId)
      return save(jobId, buf, { ...meta, cost: job.usage?.cost ?? null, signed_url: job.urls?.[0] ?? null, expires_at: job.expires_at ?? null })
    }
    if (['failed', 'cancelled', 'expired'].includes(job.status)) {
      // terminal = o provedor encerrou o job; acompanhar de novo não adianta (o Estúdio pede "Refazer")
      const why = typeof job.error === 'string' ? job.error : job.error?.message
      throw Object.assign(new Error(why || `O job terminou com status "${job.status}".`), { terminal: true, jobStatus: job.status })
    }
    onProgress?.({ status: job.status_detail || job.status, progress: job.progress ?? null })
    await sleep(intervalMs)
  }
}

export function save(jobId, buffer, meta) {
  const existing = listOutputs(500).find((r) => r.job_id === jobId)
  if (existing) return existing
  mkdirSync(OUTPUTS, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const name = `${stamp}-${slug(meta?.title || meta?.prompt)}`
  const file = join(OUTPUTS, `${name}.mp4`)
  writeFileSync(file, buffer)
  const record = {
    id: name,
    job_id: jobId,
    file: basename(file),
    path: file,
    created_at: new Date().toISOString(),
    ...meta,
  }
  writeFileSync(join(OUTPUTS, `${name}.json`), JSON.stringify(record, null, 2))
  return record
}

export function listOutputs(limit = 50) {
  if (!existsSync(OUTPUTS)) return []
  return readdirSync(OUTPUTS)
    .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
    .sort()
    .reverse()
    .slice(0, limit)
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(OUTPUTS, f), 'utf8'))
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

/** Descrição curta e segura do pedido (sem base64) para guardar no histórico. */
export function describeRequest(o) {
  return {
    title: o.title ?? null,
    model: o.model || config().defaultModel,
    prompt: o.prompt ?? '',
    original_request: o.originalRequest ?? null,
    duration: o.duration ?? null,
    resolution: o.resolution ?? null,
    aspect_ratio: o.aspectRatio ?? null,
    audio: o.audio ?? null,
    seed: o.seed ?? null,
    task: o.task ?? 'generate',
    previous_job_id: o.previousJobId ?? null,
    first_frame: o.firstFrame ? basename(o.firstFrame) : null,
    last_frame: o.lastFrame ? basename(o.lastFrame) : null,
    references: (o.references ?? []).map((r) => basename(typeof r === 'string' ? r : r.path)),
    source: o.source ?? 'cli',
  }
}

// ---------------- aprimorar prompt (CLI) ----------------

export const GUIDE = readFileSync(join(ROOT, 'tools', 'prompt-guide.md'), 'utf8')

export async function enhancePrompt(request, ctx = {}) {
  const c = requireKey()
  const sys = `You are a senior film director and prompt engineer for the HappyWan video model. Rewrite the user's request into ONE production-ready video prompt following this guide strictly. Reply with the prompt only, no commentary.\n\n${GUIDE}`
  const user = `Request: ${request}\nDuration: ${ctx.duration ?? 'model default'} s\nAspect ratio: ${ctx.aspectRatio ?? 'default'}\nReferences (in order, cite them as Image N / Video N / Audio N): ${ctx.refsSummary || 'none'}\nFirst frame image: ${ctx.firstFrame ? 'yes' : 'no'}; last frame image: ${ctx.lastFrame ? 'yes' : 'no'}\nAudio output: ${ctx.audio === false ? 'off' : 'on'}`
  const res = await fetch(`${c.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'VideoMaking' },
    body: JSON.stringify({ model: c.promptModel, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }),
  })
  if (!res.ok) throw new Error(`Falha ao aprimorar o prompt (${res.status}): ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  return j.choices?.[0]?.message?.content?.trim() || request
}

/** Resumo "Image 1: personagem.png, Audio 1: voz.mp3" para o prompt citar as referências. */
export function refsSummary(references = []) {
  const n = { image: 0, video: 0, audio: 0 }
  const label = { image: 'Image', video: 'Video', audio: 'Audio' }
  return references
    .map((r) => {
      const path = typeof r === 'string' ? r : r.path
      const kind = (typeof r === 'object' && r.kind) || kindOf(path) || 'image'
      n[kind] = (n[kind] ?? 0) + 1
      return `${label[kind]} ${n[kind]}: ${basename(path)}`
    })
    .join(', ')
}
