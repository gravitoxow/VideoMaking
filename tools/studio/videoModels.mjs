// Catálogo de modelos de vídeo da OpenRouter (GET /api/v1/videos/models) com preço, limites e selos.
import { HAPPYWAN, MODEL_FACTS, config, estimateCost as builtinCost } from '../lib/core.mjs'

const RES = ['480p', '720p', '1080p', '2k', '4k']
const FAMILIES = /happywan|wan|muse|veo|sora|kling|seedance|hailuo|minimax|runway|gen-?\d|luma|ray|vidu|pika|hunyuan|ltx|pixverse|cogvideo|mochi|grok/i
let cache = { at: 0, list: [] }

/** Tira markdown cru ([texto](url), **negrito**, `código`) das descrições da API. */
export function cleanText(t) {
  return String(t)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Pixels por resolução (16:9) para converter preço por token em preço por segundo.
const PIXELS = { '360p': 640 * 360, '480p': 854 * 480, '720p': 1280 * 720, '768p': 1365 * 768, '1080p': 1920 * 1080, '2k': 2560 * 1440, '4k': 3840 * 2160 }
const TOKEN_FPS = 24 // fórmula de tokens do Seedance: largura x altura x fps x segundos / 1024
const TOKEN_MARGIN = 1.1 // folga de segurança: é estimativa, a cobrança real vem da API
const RES_RE = /(?:^|_)(\d{3,4}p|[1-4]k)(?:_|$)/
const SKIP_RE = /input_video|video_input|video_continuation|per_image|input_image|reference_image|reference_input|minimum|megapixel|per_generation|upscale|per_video(?!_output)/

/**
 * Converte o "pricing_skus" da OpenRouter em US$ por segundo, por resolução (chaves em minúsculas, '*' = qualquer).
 * Formatos conhecidos: "duration_seconds[_audio][_res]" (US$/s), "video_output_seconds[_res]" (US$/s, Muse),
 * "cents_per_[video_]second[_output][_res]" (centavos/s) e "video_tokens[_res]" (US$ por token → convertido com a
 * fórmula de tokens, marcado como estimado). "input_video_seconds[_res]" / "video_input_seconds" (vídeo enviado
 * para editar/estender/referência) vão para "input".
 * Quando há variantes (com/sem áudio, qualidade low/high, referência) usa a MAIS CARA, para nunca subestimar.
 * Formato desconhecido ou fora do plausível = sem preço (o Estúdio não gera e mostra o preço bruto).
 */
export function parsePricing(skus, resolutions = []) {
  const price = {}
  const input = {}
  const raw = {}
  let approx = false
  const put = (res, val) => {
    if (!Number.isFinite(val) || val < 0.005 || val > 5) return // fora do plausível por segundo
    if (price[res] == null || val > price[res]) price[res] = val
  }
  const tokens = {}
  for (const [k, v] of Object.entries(skus ?? {})) {
    const key = k.toLowerCase()
    const n = parseFloat(String(v))
    raw[k] = String(v)
    if (!Number.isFinite(n) || n <= 0) continue
    const res = key.match(RES_RE)?.[1] ?? '*'
    if (/^(input_video|video_input)_seconds/.test(key)) {
      if (n >= 0.005 && n <= 5 && (input[res] == null || n > input[res])) input[res] = n
      continue
    }
    if (SKIP_RE.test(key)) continue
    if (/^cents_per_(video_)?(output_)?second|^cents_per_second/.test(key) || /cents_per_(video_)?(output_)?second/.test(key)) put(res, n / 100)
    else if (/duration_seconds|per_second|output_seconds/.test(key) && !key.includes('cents')) put(res, n)
    else if (/^video_tokens(_(\d{3,4}p|[1-4]k))?$/.test(key)) tokens[res] = n
  }
  if (!Object.keys(price).length && Object.keys(tokens).length) {
    const list = [...new Set([...resolutions.map((r) => String(r).toLowerCase()), ...Object.keys(tokens).filter((r) => r !== '*')])]
    for (const r of list) {
      const per = tokens[r] ?? tokens['*']
      if (per == null || !PIXELS[r]) continue
      put(r, per * ((PIXELS[r] * TOKEN_FPS) / 1024) * TOKEN_MARGIN)
      approx = true
    }
  }
  return { price, input, approx, raw: Object.keys(price).length ? null : raw }
}

export function specFromApi(raw) {
  const out = (raw.output_modalities ?? []).find((o) => o?.type === 'video')?.supported_parameters ?? {}
  const inputs = raw.input_modalities ?? []
  const durList = (raw.supported_durations ?? (out.duration?.type === 'enum' ? out.duration.values : undefined))?.filter((d) => d > 0)
  const durations = durList?.length
    ? { min: Math.min(...durList), max: Math.max(...durList), list: [...durList].sort((a, b) => a - b) }
    : out.duration?.min != null
      ? { min: out.duration.min, max: out.duration.max }
      : { min: 1, max: 10 }
  const resolutions = raw.supported_resolutions ?? out.resolution?.values ?? []
  const aspects = raw.supported_aspect_ratios ?? out.aspect_ratio?.values ?? []
  const frames = raw.supported_frame_images ?? (inputs.some((i) => i?.type === 'image') ? ['first_frame'] : [])
  const imgEntry = inputs.find((i) => i?.type === 'image')
  const audEntry = inputs.find((i) => i?.type === 'audio')
  const roles = imgEntry?.supported_inputs?.role?.values
  // null = a API não deixa claro (o Estúdio tenta enviar; se o modelo recusar, o erro vem antes de cobrar)
  let refImages = null
  if (!imgEntry) refImages = 0
  else if (roles && roles.every((r) => r === 'first_frame' || r === 'last_frame')) refImages = 0
  else if (imgEntry.max_count ?? imgEntry.max) refImages = imgEntry.max_count ?? imgEntry.max
  const known = builtin().find((b) => b.id === raw.id) // fatos já conhecidos/testados têm prioridade
  const { price, input, approx, raw: priceRaw } = parsePricing(raw.pricing_skus, resolutions)
  return {
    id: raw.id,
    name: String(raw.name ?? raw.id).replace(/^[^:]+:\s*/, ''),
    vendor: String(raw.name ?? '').includes(':') ? raw.name.split(':')[0] : raw.id.split('/')[0],
    description: cleanText(raw.description ?? ''),
    created: raw.created ?? null,
    durations,
    resolutions,
    aspects,
    frames: known?.frames ?? frames,
    refImages: known?.refImages ?? refImages,
    refAudios: known?.refAudios ?? (audEntry ? (audEntry.max_count ?? audEntry.max ?? 1) : 0),
    audio: !!(raw.generate_audio ?? out.generate_audio),
    audioAlways: known?.audioAlways ?? false,
    seed: known?.seed ?? raw.seed !== false,
    citation: known?.citation ?? 'plain',
    price: Object.keys(price).length ? price : known?.price ?? {},
    inputPrice: Object.keys(input).length ? input : known?.inputPrice ?? {},
    maxInputVideoSeconds: known?.maxInputVideoSeconds ?? null,
    priceApprox: approx,
    priceRaw: Object.keys(price).length || known?.price ? null : priceRaw,
  }
}

/** Modelos embutidos (sem internet): HappyWan, HappyWan Prime e Muse Video 2, com os fatos conferidos em core.mjs. */
function builtin() {
  const desc = {
    'alibaba/happywan': 'Texto, quadro inicial/final e até 50 imagens de referência.',
    'alibaba/happywan-prime': 'Versão rápida do HappyWan, com as mesmas entradas.',
    'meta/muse-video-2': 'Da Meta: áudio sempre incluso, até 20 imagens de referência (@Image1), sem quadro inicial. Só 720p, 4 a 30 s.',
  }
  return Object.entries(MODEL_FACTS).map(([id, f]) => ({
    id,
    name: f.name,
    vendor: f.vendor,
    description: desc[id] ?? '',
    created: null,
    durations: f.durations ?? HAPPYWAN.durations,
    resolutions: f.resolutions ?? HAPPYWAN.resolutions,
    aspects: f.aspectRatios ?? HAPPYWAN.aspectRatios,
    frames: f.frameImages ?? ['first_frame', 'last_frame'],
    refImages: f.references?.image ?? 50,
    refAudios: f.references?.audio ?? HAPPYWAN.references.audio,
    audio: f.audio ?? true,
    audioAlways: !!f.audioAlways,
    seed: f.seed !== false,
    citation: f.citation ?? 'plain',
    price: f.price,
    inputPrice: f.inputVideoPrice ?? {},
    maxInputVideoSeconds: f.maxInputVideoSeconds ?? null,
  }))
}

export async function loadVideoModels(force = false) {
  if (!force && Date.now() - cache.at < 10 * 60_000 && cache.list.length) return cache.list
  const c = config()
  try {
    const res = await fetch(`${c.baseUrl}/videos/models`, { headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {} })
    if (!res.ok) throw new Error(String(res.status))
    const j = await res.json()
    const list = (j.data ?? []).map(specFromApi)
    if (list.length) cache = { at: Date.now(), list }
  } catch {
    if (!cache.list.length) cache = { at: Date.now() - 9 * 60_000, list: builtin() } // tenta de novo em 1 min
  }
  return cache.list
}

export const cachedModels = () => (cache.list.length ? cache.list : builtin())
export const findModel = (id) => cachedModels().find((m) => m.id === id)

/** Preço por segundo na resolução (ou a mais próxima / única informada). */
export function rate(m, res) {
  const p = m?.price ?? {}
  return p[String(res).toLowerCase()] ?? p['*'] ?? null
}

/**
 * Estimativa em US$ (null = preço desconhecido: o Estúdio não gera sem estimativa).
 * inputVideoSeconds = segundos de vídeo enviados (editar/estender/referência de vídeo), cobrados à parte.
 */
export function priceFor(modelId, res, seconds, inputVideoSeconds = 0) {
  const m = findModel(modelId)
  if (!m) return builtinCost(res, seconds, modelId, inputVideoSeconds)
  const r = rate(m, res)
  if (r == null) return null
  const p = m.inputPrice ?? {}
  const inRate = inputVideoSeconds > 0 ? (p[String(res).toLowerCase()] ?? p['*'] ?? (Object.values(p).length ? Math.max(...Object.values(p)) : 0)) : 0
  return Math.round((r * seconds + inRate * inputVideoSeconds) * 100) / 100
}

/**
 * Estimativa para a CLI e o Claude (MCP): usa a tabela de preços AO VIVO da OpenRouter (com cache de 10 min).
 * Antes só HappyWan e HappyWan Prime tinham preço; qualquer outro modelo passava sem limite diário/por vídeo.
 * null = preço desconhecido (o Claude pede confirmação e o custo real entra no registro quando o vídeo termina).
 */
export async function estimateLive(modelId, resolution, seconds, inputVideoSeconds = 0) {
  try {
    await loadVideoModels()
  } catch {
    /* usa o que tiver em cache */
  }
  return priceFor(modelId, resolution, seconds, inputVideoSeconds)
}

/** Ajusta pedido do bloco aos limites do modelo escolhido. */
export function fit(m, { duration, resolution }) {
  if (!m) return { duration, resolution, warnings: [] }
  const warnings = []
  let d = duration
  if (m.durations.list?.length) {
    const ok = m.durations.list.filter((x) => x >= duration)
    d = ok[0] ?? m.durations.list[m.durations.list.length - 1]
  } else d = Math.max(m.durations.min, Math.min(m.durations.max, duration))
  if (d !== duration) warnings.push(`duração ajustada de ${duration}s para ${d}s`)
  let r = resolution
  if (m.resolutions.length && !m.resolutions.includes(r)) {
    const order = RES
    const ix = (x) => order.indexOf(String(x).toLowerCase())
    const want = ix(r)
    r = [...m.resolutions].sort((a, b) => Math.abs(ix(a) - want) - Math.abs(ix(b) - want))[0]
    warnings.push(`resolução ajustada para ${r}`)
  }
  return { duration: d, resolution: r, warnings }
}

/** Lista com selos para a interface. */
export function describeModels(list, selected) {
  const now = Date.now() / 1000
  const topPerFamily = new Map()
  for (const m of list) {
    const fam = (m.id.match(FAMILIES)?.[0] ?? '').toLowerCase()
    if (!fam) continue
    const key = `${m.vendor}:${fam.replace(/prime|pro/g, '')}`
    const cur = topPerFamily.get(key)
    const score = (m.created ?? 0) * 1e3 + (rate(m, '720p') ?? 0)
    if (!cur || score > cur.score) topPerFamily.set(key, { id: m.id, score })
  }
  const tops = new Set([...topPerFamily.values()].map((x) => x.id))
  const compat = list.filter((m) => m.frames.includes('first_frame') && m.refImages !== 0)
  const cheapest = compat.map((m) => ({ id: m.id, r: rate(m, '480p') ?? (Object.values(m.price ?? {}).length ? Math.min(...Object.values(m.price)) : 1e9) })).sort((a, b) => a.r - b.r)[0]?.id
  const newest = [...list].filter((m) => m.created).sort((a, b) => b.created - a.created)[0]?.id
  return list.map((m) => {
    const badges = []
    if (m.id === 'alibaba/happywan') badges.push('Testado no Estúdio')
    if (m.created && now - m.created < 60 * 86400) badges.push('Novo')
    else if (m.id === newest) badges.push('Novo')
    if (tops.has(m.id) && FAMILIES.test(m.id)) badges.push('Top')
    if (m.id === cheapest) badges.push('Mais barato')
    const full = m.frames.includes('first_frame') && m.refImages !== 0
    return { ...m, badges, studioCompatible: full, selected: m.id === selected }
  })
}
