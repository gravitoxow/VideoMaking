// Núcleo compartilhado pela CLI e pelo servidor MCP: chave, referências locais,
// envio do job para a OpenRouter, acompanhamento e gravação do vídeo em outputs/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { APP_ROOT, ENV_PATH, OUTPUTS_DIR } from './paths.mjs'
import { readEnvFile, writeEnvValue } from './env.mjs'
import { commitReservation, markReservationUncertain, recentDuplicate, releaseReservation, requestHash, reserve, settleSpend } from './spend.mjs'

export const ROOT = APP_ROOT
export const OUTPUTS = OUTPUTS_DIR
export const ENV_FILE = ENV_PATH

// ---------------- configuração ----------------

// Leitura/gravação do .env.local ficam em env.mjs (uma cópia só, com proteção contra quebra de linha).
export { readEnvFile, writeEnvValue }

let desktopKey = ''
export function setDesktopKey(value) { desktopKey = value }
export function config() {
  const env = { ...readEnvFile(), ...process.env }
  return {
    apiKey: desktopKey || env.OPENROUTER_API_KEY || '',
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
    throw await apiError(res)
  }
  return res
}

/**
 * Transforma uma resposta de erro da OpenRouter em um Error com .status e texto que diz o que fazer.
 * O 402 tem três causas diferentes (error.metadata.limit_source) e cada uma pede uma ação diferente.
 */
export async function apiError(res, where = 'OpenRouter') {
  const txt = await res.text().catch(() => '')
  let msg = txt
  let meta = {}
  try {
    const j = JSON.parse(txt)
    msg = j?.error?.message ?? j?.message ?? txt
    meta = j?.error?.metadata ?? {}
  } catch {
    /* texto */
  }
  const wait = Number(res.headers?.get?.('retry-after')) || 0
  const err = new Error(paymentHint(res.status, meta.limit_source, wait) ?? `${where} ${res.status}: ${String(msg).slice(0, 500)}`)
  err.status = res.status
  err.limitSource = meta.limit_source ?? null
  return err
}

export function paymentHint(status, source, wait = 0) {
  if (status !== 402) return null
  if (source === 'openrouter_in_flight_budget')
    return `A OpenRouter segurou este pedido (402) porque os pedidos em andamento já reservam o seu saldo. Espere ${wait ? `${wait} s` : 'os vídeos atuais terminarem'} e tente de novo. Nada foi cobrado.`
  if (source === 'openrouter_key_limit') return 'O limite de gasto desta chave da OpenRouter acabou (402). Aumente o limite em openrouter.ai/settings/keys. Nada foi cobrado.'
  return 'Saldo insuficiente na OpenRouter para este pedido (402). Ela exige uma folga acima do preço do vídeo. Adicione créditos em openrouter.ai/settings/credits ou diminua a duração/resolução. Nada foi cobrado.'
}

let balanceCache = { at: 0, value: null }
/**
 * Quanto resta na OpenRouter, em US$. Consulta grátis, com cache de 60 s.
 * /credits só responde a chaves de administração; as comuns informam apenas o limite da própria chave (/key).
 * { usd: null } = a OpenRouter não informa (nunca inventamos um saldo).
 */
export async function getBalance(force = false) {
  if (!force && balanceCache.value && Date.now() - balanceCache.at < 60_000) return balanceCache.value
  const c = config()
  let value = { usd: null, source: 'unknown' }
  if (c.apiKey) {
    const read = async (path) => {
      const res = await fetch(`${c.baseUrl}${path}`, { headers: { Authorization: `Bearer ${c.apiKey}` }, signal: AbortSignal.timeout(6000) })
      return res.ok ? (await res.json())?.data : null
    }
    const credits = await read('/credits').catch(() => null)
    if (Number.isFinite(credits?.total_credits) && Number.isFinite(credits?.total_usage)) value = { usd: credits.total_credits - credits.total_usage, source: 'credits' }
    else {
      const key = await read('/key').catch(() => null)
      if (Number.isFinite(key?.limit_remaining)) value = { usd: key.limit_remaining, source: 'key' }
    }
  }
  if (value.usd != null) value.usd = Math.round(value.usd * 100) / 100
  balanceCache = { at: Date.now(), value }
  return value
}

/** Recusa antes de enviar quando o saldo conhecido não cobre o pedido. Saldo desconhecido não bloqueia. */
export async function assertBalance(usd) {
  if (!(usd > 0)) return
  const b = await getBalance()
  if (b.usd != null && b.usd < usd)
    throw new Error(`Saldo insuficiente na OpenRouter: ${b.source === 'key' ? 'esta chave ainda pode gastar' : 'restam'} $${b.usd.toFixed(2)} e este pedido custa ~$${usd.toFixed(2)}. Nada foi enviado.`)
}

// ---------------- modelos ----------------

export const HAPPYWAN = {
  id: 'alibaba/happywan',
  name: 'HappyWan',
  durations: { min: 2, max: 45 },
  resolutions: ['480p', '720p', '1080p'],
  aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  frameImages: ['first_frame', 'last_frame'],
  references: { image: 50, video: 10, audio: 10 },
  audio: true,
  tasks: ['generate', 'edit', 'extend'],
  pricePerSecond: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
}

/**
 * Fatos conferidos dos modelos embutidos (OpenRouter, 16/12/2026). Valem para a CLI, o Claude (MCP) e o Estúdio,
 * e têm prioridade sobre o que a API não informa. Preços em US$ por segundo, por resolução.
 *  - seed: false = a API recusa o campo seed;
 *  - audioAlways: o modelo sempre gera áudio e a API recusa generate_audio;
 *  - citation: "at" = o prompt cita as referências como @Image1 / @Video1 / @Audio1 (Meta Muse).
 */
export const MODEL_FACTS = {
  'alibaba/happywan': {
    name: 'HappyWan',
    vendor: 'Alibaba',
    price: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
    inputVideoPrice: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
  },
  'alibaba/happywan-prime': {
    name: 'HappyWan Prime',
    vendor: 'Alibaba',
    price: { '480p': 0.068, '720p': 0.14, '1080p': 0.28, '4k': 0.51 },
    resolutions: ['480p', '720p', '1080p', '4k'],
    inputVideoPrice: { '480p': 0.0408, '720p': 0.084, '1080p': 0.168 },
  },
  'meta/muse-video-2': {
    name: 'Muse Video 2',
    vendor: 'Meta',
    durations: { min: 4, max: 30 },
    resolutions: ['720p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    frameImages: [],
    references: { image: 20, video: 5, audio: 5 },
    audio: true,
    audioAlways: true,
    seed: false,
    citation: 'at',
    tasks: ['generate'],
    price: { '720p': 0.08 },
    inputVideoPrice: { '*': 0.08 },
    maxInputVideoSeconds: 30,
  },
}

/** Como o prompt cita a n-ésima referência: "Image 1" (padrão) ou "@Image1" (Meta Muse). */
export function citeRef(modelId, kind, n) {
  const word = kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'Image'
  return MODEL_FACTS[modelId]?.citation === 'at' ? `@${word}${n}` : `${word} ${n}`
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

/** Preço por segundo na resolução; sem resolução (ou desconhecida) usa a mais cara, para nunca subestimar. */
function rateIn(table, resolution) {
  if (!table) return null
  const r = String(resolution ?? '').toLowerCase()
  return table[r] ?? table['*'] ?? (Object.values(table).length ? Math.max(...Object.values(table)) : null)
}

/**
 * Estimativa em US$ pela tabela embutida (sem internet). null = preço desconhecido para esse modelo.
 * inputVideoSeconds = segundos de vídeo enviados (editar/estender/referência), cobrados à parte por alguns modelos.
 */
export function estimateCost(resolution, seconds, modelId = HAPPYWAN.id, inputVideoSeconds = 0) {
  const f = MODEL_FACTS[modelId]
  if (!f) return null
  const out = rateIn(f.price, resolution ?? '720p')
  if (out == null) return null
  const inp = inputVideoSeconds > 0 ? (rateIn(f.inputVideoPrice, resolution ?? '720p') ?? 0) : 0
  return Math.round((out * (seconds ?? 5) + inp * inputVideoSeconds) * 100) / 100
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

/**
 * Segundos de vídeo que o pedido ENVIA (referências de vídeo + vídeo base de editar/estender), para a estimativa.
 * Arquivo local: lê a duração com o ffmpeg. URL ou duração ilegível: conta o pior caso (o máximo do modelo, ou 10 s),
 * para nunca subestimar. O custo real substitui a estimativa quando o vídeo fica pronto.
 */
export async function inputVideoSeconds(o) {
  const model = o.model || config().defaultModel
  const facts = MODEL_FACTS[model] ?? {}
  const worst = facts.maxInputVideoSeconds ?? 10
  let secs = 0
  const refs = (o.references ?? []).map((r) => (typeof r === 'string' ? { path: r } : r))
  for (const r of refs) {
    if ((r.kind || kindOf(r.path)) !== 'video') continue
    let d = 0
    if (!/^(https?:|data:)/i.test(r.path) && existsSync(resolve(r.path))) {
      try {
        const { probe } = await import('../studio/edit.mjs')
        d = (await probe(resolve(r.path))).duration
      } catch {
        d = 0
      }
    }
    secs += d > 0 ? d : worst
  }
  if (o.task && o.task !== 'generate' && o.previousJobId) {
    const prev = listOutputs(500).find((x) => x.job_id === o.previousJobId)
    secs += prev?.duration > 0 ? prev.duration : worst
  }
  return facts.maxInputVideoSeconds ? Math.min(secs, facts.maxInputVideoSeconds) : secs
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
  const facts = MODEL_FACTS[model] ?? {}
  const body = { model }
  if (o.prompt) body.prompt = o.prompt
  if (o.duration != null) body.duration = Math.round(o.duration)
  if (o.resolution) body.resolution = o.resolution
  if (o.aspectRatio && !o.firstFrame) body.aspect_ratio = o.aspectRatio
  // Muse Video 2 sempre gera áudio e recusa o campo generate_audio (até com true)
  if (o.audio != null && !facts.audioAlways) body.generate_audio = !!o.audio
  // seed só para modelos que aceitam (Muse Video 2 recusa)
  if (facts.seed !== false) body.seed = o.seed ?? Math.floor(Math.random() * 2_147_483_647)

  if (facts.frameImages && (o.firstFrame || o.lastFrame)) {
    const which = o.firstFrame && !facts.frameImages.includes('first_frame') ? 'primeiro quadro' : o.lastFrame && !facts.frameImages.includes('last_frame') ? 'último quadro' : null
    if (which)
      throw new Error(`${facts.name} não aceita ${which}. Envie a imagem como referência e cite no prompt como ${citeRef(model, 'image', 1)}.`)
  }
  if (facts.tasks && o.task && o.task !== 'generate' && !facts.tasks.includes(o.task))
    throw new Error(`${facts.name} não tem o modo "${o.task}". Para editar, envie o vídeo como referência e comece o prompt com "Edit ${citeRef(model, 'video', 1)}: ...".`)

  const refs = (o.references ?? []).map((r) => (typeof r === 'string' ? { path: r } : r))
  if ((o.firstFrame || o.lastFrame) && refs.length && model.startsWith('alibaba/'))
    throw new Error(`${facts.name ?? model} não combina primeiro/último quadro com referências no mesmo pedido: as referências seriam ignoradas. Tire o quadro, ou envie-o como primeira referência e escreva "Use Image 1 as the opening frame" no prompt.`)
  // conferido ANTES de reservar: a OpenRouter aceita imagem e áudio embutidos, mas vídeo só por endereço https
  if (refs.some((r) => (r.kind || kindOf(r.path)) === 'video' && !/^https:/i.test(r.path)))
    throw new Error('A OpenRouter só aceita vídeo de referência por link https; um arquivo do computador é recusado. Hospede o vídeo e use o link, ou, se ele foi gerado aqui, use editar/estender com o job_id.')

  const frames = []
  if (o.firstFrame) frames.push({ ...part('image', toUrl(o.firstFrame)), frame_type: 'first_frame' })
  if (o.lastFrame) frames.push({ ...part('image', toUrl(o.lastFrame)), frame_type: 'last_frame' })
  if (frames.length) body.frame_images = frames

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

/** Nome novo em outputs/, com data e título. */
export function outputName(title) {
  mkdirSync(OUTPUTS, { recursive: true })
  return `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${slug(title)}`
}

export function save(jobId, buffer, meta) {
  const existing = listOutputs(500).find((r) => r.job_id === jobId)
  if (existing) return existing
  const name = outputName(meta?.title || meta?.prompt)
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

export const GUIDE = readFileSync(join(ROOT, 'tools', 'assets', 'prompt-guide.md'), 'utf8')

/** Reescreve o pedido como direção de cena. Uma chamada de texto paga; devolve { text, cost, model }. */
export async function directPrompt(request, ctx = {}) {
  const c = requireKey()
  const modelId = ctx.model || c.defaultModel
  const facts = MODEL_FACTS[modelId]
  const at = facts?.citation === 'at'
  const sys = `You are a senior film director and prompt engineer for the ${facts?.name ?? modelId} video model. Rewrite the user's request into ONE production-ready video prompt following this guide strictly. Keep every fact, name, line of dialogue and look the user asked for; add direction, not new story. Reply with the prompt only, no commentary.\n\n${GUIDE}`
  const cite = at ? 'cite them exactly as @Image1 / @Video1 / @Audio1, no space' : 'cite them as Image N / Video N / Audio N'
  const user = `Request: ${request}\nDuration: ${ctx.duration ?? 'model default'} s\nAspect ratio: ${ctx.aspectRatio ?? 'default'}\nReferences (in order, ${cite}): ${ctx.refsSummary || 'none'}\nFirst frame image: ${ctx.firstFrame ? 'yes' : 'no'}; last frame image: ${ctx.lastFrame ? 'yes' : 'no'}${ctx.task === 'extend' ? '; this EXTENDS an existing video: describe only what happens next' : ctx.task === 'edit' ? '; this EDITS an existing video: say what changes and what stays identical' : ''}\nAudio output: ${facts?.audioAlways ? 'always on (this model always generates synchronized audio)' : ctx.audio === false ? 'off' : 'on'}`
  // passa pelo mesmo caminho do Diretor: reserva no teto diário, custo real no registro e preço conhecido
  const { chat, listTextModels, picks } = await import('../studio/llm.mjs')
  const models = await listTextModels()
  const model = models.find((m) => m.id === c.promptModel && m.priced)?.id ?? picks(models).flash
  const r = await chat({ model, system: sys, user, maxTokens: 2500 })
  return { text: r.text, cost: r.cost, model }
}

export const enhancePrompt = async (request, ctx) => (await directPrompt(request, ctx)).text

/** Resumo "Image 1: personagem.png, Audio 1: voz.mp3" (ou "@Image1: ..." no Muse) para o prompt citar as referências. */
export function refsSummary(references = [], modelId = HAPPYWAN.id) {
  const n = { image: 0, video: 0, audio: 0 }
  return references
    .map((r) => {
      const path = typeof r === 'string' ? r : r.path
      const kind = (typeof r === 'object' && r.kind) || kindOf(path) || 'image'
      n[kind] = (n[kind] ?? 0) + 1
      return `${citeRef(modelId, kind, n[kind])}: ${basename(path)}`
    })
    .join(', ')
}
