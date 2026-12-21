// Modelos de vídeo mais usados, na ordem do ranking público da OpenRouter (openrouter.ai/rankings/video).
// A API não oferece esse ranking para vídeo; a página publica a lista em dados estruturados (JSON-LD).
import { config } from './core.mjs'

const TTL = 6 * 60 * 60_000
let cache = { at: 0, ids: [] }

/** Tira os ids ("vendor/modelo") do ItemList de modelos que estiver no HTML. */
export function parseRanking(html) {
  let best = []
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk)
    if (!o || typeof o !== 'object') return
    if (o['@type'] === 'ItemList' && Array.isArray(o.itemListElement)) {
      const ids = [...o.itemListElement]
        .sort((a, b) => (a?.position ?? 0) - (b?.position ?? 0))
        .map((i) => String(i?.item?.['@id'] ?? i?.item?.url ?? i?.item ?? i?.url ?? '').match(/^https:\/\/openrouter\.ai\/([\w.-]+\/[\w.-]+)$/)?.[1])
        .filter(Boolean)
      if (ids.length > best.length) best = ids
    }
    Object.values(o).forEach(walk)
  }
  for (const m of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      walk(JSON.parse(m[1]))
    } catch {
      /* bloco inválido: tenta o próximo */
    }
  }
  return best.length >= 3 ? best.slice(0, 30) : []
}

/** { ids, at } ou lista vazia quando a página não respondeu (o app usa a última lista que tiver). */
export async function videoRanking(force = false) {
  if (!force && cache.ids.length && Date.now() - cache.at < TTL) return cache
  try {
    const res = await fetch(`${new URL(config().baseUrl).origin}/rankings/video`, { headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(12_000) })
    const ids = res.ok ? parseRanking(await res.text()) : []
    if (ids.length) cache = { at: Date.now(), ids }
  } catch {
    /* sem conexão: fica com a última */
  }
  return cache
}
