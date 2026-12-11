// Catálogo de modelos de vídeo da OpenRouter (GET /api/v1/videos/models) com preço, limites e selos.
import { HAPPYWAN, config, estimateCost as builtinCost } from '../core.mjs'

const RES = ['480p', '720p', '1080p', '2k', '4k']
const FAMILIES = /happywan|wan|veo|sora|kling|seedance|hailuo|minimax|runway|gen-?\d|luma|ray|vidu|pika|hunyuan|ltx|pixverse|cogvideo|mochi|grok/i
let cache = { at: 0, list: [] }

/** Tira markdown cru ([texto](url), **negrito**, `código`) das descrições da API. */
export function cleanText(t) {
  return String(t)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Lê os preços da API SÓ quando a unidade é claramente "US$ por segundo de vídeo".
 * Qualquer outra unidade (por token, por megapixel, por vídeo, por milhão…) vira "desconhecida":
 * o Estúdio mostra o preço bruto e NÃO gera, em vez de multiplicar errado (bug do Seedance "< US$ 0,01").
 */
export function parsePricing(skus) {
  const price = {}
  const raw = {}
  for (const [k, v] of Object.entries(skus ?? {})) {
    const key = k.toLowerCase()
    const n = parseFloat(String(v))
    raw[k] = String(v)
    if (!Number.isFinite(n) || n <= 0) continue
    if (/token|million|mega|pixel|frame|image|per[_-]?(video|generation|request|clip|minute|hour)|1k|1m/.test(key) && !/per[_-]?second/.test(key)) continue
    if (!/per[_-]?second|_second|\/s$|^second/.test(key)) continue
    if (/token|million|mega|pixel/.test(key) && /per[_-]?(million|mega)/.test(key)) continue
    const val = key.includes('cents') ? n / 100 : n
    if (val < 0.005 || val > 5) continue // fora do plausível por segundo: provavelmente é outra unidade
    const res = RES.find((r) => key.includes(r)) ?? '*'
    if (price[res] == null || val < price[res]) price[res] = val
  }
  return { price, raw: Object.keys(price).length ? null : raw }
}

export function specFromApi(raw) {
  const out = (raw.output_modalities ?? []).find((o) => o?.type === 'video')?.supported_parameters ?? {}
  const inputs = raw.input_modalities ?? []
  const durList = raw.supported_durations ?? (out.duration?.type === 'enum' ? out.duration.values : undefined)
  const durations = durList?.length
    ? { min: Math.min(...durList), max: Math.max(...durList), list: [...durList].sort((a, b) => a - b) }
    : out.duration?.min != null
      ? { min: out.duration.min, max: out.duration.max }
      : { min: 1, max: 10 }
  const resolutions = raw.supported_resolutions ?? out.resolution?.values ?? []
  const aspects = raw.supported_aspect_ratios ?? out.aspect_ratio?.values ?? []
  const frames = raw.supported_frame_images ?? (inputs.some((i) => i?.type === 'image') ? ['first_frame'] : [])
  const imgEntry = inputs.find((i) => i?.type === 'image')
  const roles = imgEntry?.supported_inputs?.role?.values
  // null = a API não deixa claro (o Estúdio tenta enviar; se o modelo recusar, o erro vem antes de cobrar)
  let refImages = null
  if (!imgEntry) refImages = 0
  else if (roles && roles.every((r) => r === 'first_frame' || r === 'last_frame')) refImages = 0
  else if (imgEntry.max_count ?? imgEntry.max) refImages = imgEntry.max_count ?? imgEntry.max
  const known = builtin().find((b) => b.id === raw.id) // fatos já conhecidos/testados têm prioridade
  const { price, raw: priceRaw } = parsePricing(raw.pricing_skus)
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
    audio: !!(raw.generate_audio ?? out.generate_audio),
    price: known?.price && Object.keys(known.price).length ? known.price : price,
    priceRaw: known ? null : priceRaw,
  }
}

function builtin() {
  return [HAPPYWAN, { ...HAPPYWAN, id: 'alibaba/happywan-prime', name: 'HappyWan Prime', pricePerSecond: { '*': 0.068 } }].map((m) => ({
    id: m.id,
    name: m.name,
    vendor: 'Alibaba',
    description: m.id.endsWith('prime') ? 'Variante mais rápida do HappyWan.' : 'Texto, quadro inicial/final e até 50 imagens de referência.',
    created: null,
    durations: m.durations,
    resolutions: m.resolutions,
    aspects: m.aspectRatios ?? [],
    frames: ['first_frame', 'last_frame'],
    refImages: 50,
    audio: true,
    price: m.pricePerSecond,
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
  return p[res] ?? p['*'] ?? (Object.keys(p).length ? Math.min(...Object.values(p)) : null)
}

/** Estimativa em US$ (null = preço desconhecido: o Estúdio não gera sem estimativa). */
export function priceFor(modelId, res, seconds) {
  const m = findModel(modelId)
  if (!m) return builtinCost(res, seconds, modelId)
  const r = rate(m, res)
  return r == null ? null : Math.round(r * seconds * 100) / 100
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
    const want = order.indexOf(r)
    r = [...m.resolutions].sort((a, b) => Math.abs(order.indexOf(a) - want) - Math.abs(order.indexOf(b) - want))[0]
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
  const cheapest = compat.map((m) => ({ id: m.id, r: rate(m, '480p') ?? rate(m) ?? 1e9 })).sort((a, b) => a.r - b.r)[0]?.id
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
