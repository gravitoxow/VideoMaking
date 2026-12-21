// Leitura do catálogo de vídeo da OpenRouter (GET /api/v1/videos/models), usada pelo Canvas e pelo Estúdio.

// Pixels por resolução (16:9) para converter preço por token em preço por segundo.
const PIXELS = { '360p': 640 * 360, '480p': 854 * 480, '720p': 1280 * 720, '768p': 1366 * 768, '1080p': 1920 * 1080, '2k': 2560 * 1440, '4k': 3840 * 2160 }
const TOKEN_FPS = 24 // fórmula de tokens do Seedance: largura x altura x fps x segundos / 1024
const TOKEN_MARGIN = 1.1 // folga de segurança: é estimativa, a cobrança real vem da API
const RES_RE = /(?:^|_)(\d{3,4}p|[1-4]k)(?:_|$)/
// cobranças que não são por segundo gerado (ou que o app não usa, como HDR)
const SKIP_RE = /input_video|video_input|video_continuation|per_image|input_image|minimum|megapixel|per_generation|upscale|per_video(?!_output)|_hdr/

const plausible = (v) => Number.isFinite(v) && v >= 0.005 && v <= 5
const keepMax = (table, res, val) => {
  if (plausible(val) && (table[res] == null || val > table[res])) table[res] = val
}

/**
 * Converte o "pricing_skus" da OpenRouter em US$ por segundo, por resolução (chaves em minúsculas, '*' = qualquer).
 *  - price: vídeo gerado. Entre variantes (com/sem áudio, qualidade) fica a MAIS CARA, para nunca subestimar;
 *  - silent: só quando o modelo cobra menos sem áudio;
 *  - reference: quando o modelo cobra outro valor com referências;
 *  - input: segundos de vídeo ENVIADO (editar, estender, referência);
 *  - imageFee: US$ por imagem enviada; minimum: valor mínimo por pedido;
 *  - approx: o preço veio de tokens, convertido com a fórmula acima;
 *  - raw: o preço bruto, quando nada por segundo foi reconhecido (preço desconhecido, nunca um chute).
 */
export function parsePricing(skus, resolutions = []) {
  const price = {}
  const silent = {}
  const reference = {}
  const input = {}
  const tokens = {}
  const inputTokens = {}
  const raw = {}
  let imageFee = 0
  let minimum = 0
  let approx = false
  for (const [k, v] of Object.entries(skus ?? {})) {
    const key = k.toLowerCase()
    const n = parseFloat(String(v))
    raw[k] = String(v)
    if (!Number.isFinite(n) || n <= 0) continue
    const usd = key.includes('cents') ? n / 100 : n
    const res = key.match(RES_RE)?.[1] ?? '*'
    if (/^(input_video|video_input)_seconds/.test(key)) keepMax(input, res, n)
    else if (/^video_tokens.*_with_video_input$/.test(key)) inputTokens[res] = n
    else if (/^video_tokens(_(\d{3,4}p|[1-4]k))?$/.test(key)) tokens[res] = n
    else if (/^(cents_per_image_input|reference(_input)?_images)$/.test(key)) imageFee = Math.max(imageFee, usd)
    else if (/^minimum_(cents_)?per_generation$|^minimum_cents_per_generation$/.test(key)) minimum = usd
    else if (SKIP_RE.test(key)) continue
    else if (/cents_per_(video_)?(output_)?second|duration_seconds|per_second|output_seconds/.test(key)) {
      if (/(^|_)reference_/.test(key)) keepMax(reference, res, usd)
      else {
        if (key.includes('without_audio')) keepMax(silent, res, usd)
        keepMax(price, res, usd)
      }
    }
  }
  if (!Object.keys(price).length && Object.keys(tokens).length) {
    const list = new Set([...resolutions.map((r) => String(r).toLowerCase()), ...Object.keys(tokens).filter((r) => r !== '*')])
    const perSecond = (r) => ((PIXELS[r] * TOKEN_FPS) / 1024) * TOKEN_MARGIN
    for (const r of list) {
      if (!PIXELS[r]) continue
      const out = tokens[r] ?? tokens['*']
      if (out != null) keepMax(price, r, out * perSecond(r))
      const inp = inputTokens[r] ?? inputTokens['*']
      if (inp != null) keepMax(input, r, inp * perSecond(r))
      approx = true
    }
  }
  return { price, silent, reference, input, imageFee, minimum, approx, raw: Object.keys(price).length ? null : raw }
}

/** O que a saída aceita. A API lista os parâmetros aceitos: áudio "true" sem o parâmetro quer dizer sempre ligado. */
export function outputFlags(raw) {
  const params = (raw.output_modalities ?? []).find((o) => o?.type === 'video')?.supported_parameters
  const typed = !!params && Object.keys(params).length > 0
  const audio = !!(raw.generate_audio ?? params?.generate_audio)
  return {
    audio,
    audioAlways: typed && audio && !params.generate_audio,
    // null na API = "não declarado": não envia, para o pedido não ser recusado
    seed: typed ? !!params.seed : raw.seed !== false,
  }
}

/** Durações em segundos. A API usa -1 para "o modelo decide", que não serve para estimar custo. */
export const cleanDurations = (list) => list?.filter((d) => Number.isFinite(d) && d > 0).sort((a, b) => a - b)
