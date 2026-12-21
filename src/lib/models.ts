// Registro de modelos de vídeo. Cada modelo descreve o que aceita (entradas e parâmetros),
// e a UI se adapta sozinha. Para adicionar um modelo novo, basta incluir um objeto em
// BUILTIN_MODELS — ou clicar em "Sincronizar modelos" nas configurações, que importa
// todos os modelos de vídeo da OpenRouter automaticamente.

export type MediaKind = 'image' | 'video' | 'audio'
export type FrameType = 'first_frame' | 'last_frame'
export type VideoTask = 'generate' | 'edit' | 'extend'

export interface VideoModelSpec {
  id: string
  name: string
  vendor: string
  description: string
  /** Lista fixa de durações, ou intervalo contínuo (segundos). */
  durations: number[] | { min: number; max: number }
  defaultDuration: number
  resolutions: string[]
  defaultResolution?: string
  aspectRatios: string[]
  defaultAspectRatio?: string
  frameImages: FrameType[]
  /** Quantidade máxima de referências por tipo. Ausente = não aceita. */
  references: Partial<Record<MediaKind, number>>
  maxReferencesTotal?: number
  /** Pode gerar áudio junto com o vídeo. */
  audioOutput: boolean
  seed: boolean
  tasks: VideoTask[]
  qualities?: string[]
  fps?: number
  /** Preço em US$ por segundo, por resolução ("*" = qualquer). */
  pricePerSecond?: Record<string, number>
  /** Preço em US$ por segundo de vídeo ENVIADO (vídeo base ou referência de vídeo), por resolução ("*" = qualquer). */
  inputVideoPricePerSecond?: Record<string, number>
  /** Máximo de segundos de vídeo de entrada por pedido (soma das referências de vídeo). */
  maxInputVideoSeconds?: number
  /** O modelo sempre gera áudio: a API recusa o campo generate_audio. */
  audioAlways?: boolean
  /** Como o prompt cita as referências: "at" = @Image1 / @Video1 (Meta Muse); "plain" (padrão) = Image 1 / Video 1. */
  citation?: 'at' | 'plain'
  /** Edita um vídeo citado como referência ("Edit @Video1: ..."), sem o modo Editar/Estender. */
  editsByReference?: boolean
  passthrough?: string[]
  /** true quando veio da API (sincronizado), false = definido aqui. */
  synced?: boolean
}

const COMMON_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']

// Preços conferidos na OpenRouter (GET /api/v1/videos/models) em 16/12/2026. "Sincronizar modelos" traz os atuais.
const HAPPYWAN_BASE = {
  vendor: 'Alibaba',
  durations: { min: 2, max: 45 },
  defaultDuration: 5,
  resolutions: ['480p', '720p', '1080p'],
  defaultResolution: '720p',
  aspectRatios: COMMON_ASPECTS,
  defaultAspectRatio: '16:9',
  frameImages: ['first_frame', 'last_frame'] as FrameType[],
  references: { image: 50, video: 10, audio: 10 },
  maxReferencesTotal: 70,
  audioOutput: true,
  seed: true,
  tasks: ['generate', 'edit', 'extend'] as VideoTask[],
  fps: 24,
  passthrough: ['reference_task_type'],
}

export const BUILTIN_MODELS: VideoModelSpec[] = [
  {
    ...HAPPYWAN_BASE,
    id: 'alibaba/happywan',
    name: 'HappyWan',
    description:
      'Modelo all-in-one da Alibaba: texto→vídeo, imagem→vídeo (primeiro/último quadro), referências (até 50 imagens, 10 vídeos, 10 áudios), edição e extensão. 2 a 45 s a 24 fps, com áudio opcional.',
    pricePerSecond: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
    inputVideoPricePerSecond: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
  },
  {
    ...HAPPYWAN_BASE,
    id: 'alibaba/happywan-prime',
    name: 'HappyWan Prime',
    description:
      'Versão rápida do HappyWan: as mesmas entradas (primeiro/último quadro, referências, editar e estender), termina mais rápido e custa um pouco mais. 2 a 45 s a 24 fps.',
    resolutions: ['480p', '720p', '1080p', '4k'],
    pricePerSecond: { '480p': 0.068, '720p': 0.14, '1080p': 0.28, '4k': 0.51 },
    inputVideoPricePerSecond: { '480p': 0.0408, '720p': 0.084, '1080p': 0.168 },
  },
  {
    id: 'meta/muse-video-2',
    name: 'Muse Video 2',
    vendor: 'Meta',
    description:
      'Modelo de vídeo da Meta (lançado em 16/12/2026): texto→vídeo com áudio sincronizado sempre incluso, até 20 imagens, 5 vídeos e 5 áudios de referência (cite no prompt como @Image1, @Video1, @Audio1) e edição de vídeo ("Edit @Video1: ..."). 4 a 30 s, só 720p, sem quadro inicial/final e sem seed.',
    durations: { min: 4, max: 30 },
    defaultDuration: 8,
    resolutions: ['720p'],
    defaultResolution: '720p',
    aspectRatios: COMMON_ASPECTS,
    defaultAspectRatio: '16:9',
    frameImages: [],
    references: { image: 20, video: 5, audio: 5 },
    audioOutput: true,
    audioAlways: true,
    seed: false,
    tasks: ['generate'],
    fps: 24,
    pricePerSecond: { '720p': 0.08 },
    inputVideoPricePerSecond: { '*': 0.08 },
    maxInputVideoSeconds: 30,
    citation: 'at',
    editsByReference: true,
  },
]

export const DEFAULT_MODEL_ID = 'alibaba/happywan'

export function durationBounds(m: VideoModelSpec): { min: number; max: number; list?: number[] } {
  if (Array.isArray(m.durations)) {
    const list = [...m.durations].sort((a, b) => a - b)
    return { min: list[0] ?? 1, max: list[list.length - 1] ?? 10, list }
  }
  return m.durations
}

function rateFor(p: Record<string, number> | undefined, resolution: string | undefined): number | undefined {
  if (!p || !Object.keys(p).length) return undefined
  return (resolution ? p[resolution] : undefined) ?? p['*'] ?? (resolution ? undefined : Math.max(...Object.values(p)))
}

/**
 * Estimativa em US$: segundos gerados x preço da resolução, mais os segundos de vídeo enviados (vídeo base de
 * editar/estender e referências de vídeo), quando o modelo cobra por eles. null = preço desconhecido.
 */
export function estimateCost(m: VideoModelSpec, resolution: string | undefined, seconds: number, inputVideoSeconds = 0): number | null {
  const rate = rateFor(m.pricePerSecond, resolution)
  if (rate == null) return null
  const inRate = inputVideoSeconds > 0 ? rateFor(m.inputVideoPricePerSecond, resolution) : undefined
  return rate * seconds + (inRate ?? 0) * inputVideoSeconds
}

/** Como o prompt cita a n-ésima referência de um tipo: "Image 1" (padrão) ou "@Image1" (Meta Muse). */
export function citeRef(m: Pick<VideoModelSpec, 'citation'>, kind: MediaKind, n: number): string {
  const word = kind === 'image' ? 'Image' : kind === 'video' ? 'Video' : 'Audio'
  return m.citation === 'at' ? `@${word}${n}` : `${word} ${n}`
}

/**
 * Junta o que veio da API com os fatos já conferidos do modelo embutido (o que a API recusa ou não informa).
 * Vale também para modelos sincronizados antes desta versão, que ficaram salvos sem esses campos.
 */
export function withKnownFacts(spec: VideoModelSpec): VideoModelSpec {
  const known = BUILTIN_MODELS.find((b) => b.id === spec.id)
  if (!known || spec === known) return spec
  return {
    ...spec,
    references: { ...spec.references, ...known.references },
    maxReferencesTotal: spec.maxReferencesTotal ?? known.maxReferencesTotal,
    seed: known.seed === false ? false : spec.seed,
    audioAlways: known.audioAlways ?? spec.audioAlways,
    citation: known.citation ?? spec.citation,
    editsByReference: known.editsByReference ?? spec.editsByReference,
    maxInputVideoSeconds: known.maxInputVideoSeconds ?? spec.maxInputVideoSeconds,
    pricePerSecond: spec.pricePerSecond && Object.keys(spec.pricePerSecond).length ? spec.pricePerSecond : known.pricePerSecond,
    inputVideoPricePerSecond:
      spec.inputVideoPricePerSecond && Object.keys(spec.inputVideoPricePerSecond).length ? spec.inputVideoPricePerSecond : known.inputVideoPricePerSecond,
    fps: spec.fps ?? known.fps,
  }
}

// ---------- Conversão do formato da API (/api/v1/videos/models) ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

/** true para uma lista longa de inteiros seguidos (4, 5, 6, ...). */
function isRun(list: number[]): boolean {
  const l = [...list].sort((a, b) => a - b)
  return l.length > 8 && l.every((v, i) => i === 0 || v === l[i - 1] + 1)
}

export function specFromApi(raw: Any, base?: VideoModelSpec): VideoModelSpec {
  const outParams = (raw.output_modalities ?? []).find((o: Any) => o?.type === 'video')?.supported_parameters ?? {}
  const inputs: Any[] = raw.input_modalities ?? []
  const hasInput = (t: string) => inputs.some((i) => i?.type === t)

  const durationsList: number[] | undefined =
    raw.supported_durations ?? (outParams.duration?.type === 'enum' ? outParams.duration.values : undefined)
  const durRange =
    outParams.duration && outParams.duration.min != null && outParams.duration.max != null
      ? { min: outParams.duration.min, max: outParams.duration.max }
      : undefined

  const resolutions: string[] = raw.supported_resolutions ?? outParams.resolution?.values ?? base?.resolutions ?? []
  const aspects: string[] = raw.supported_aspect_ratios ?? outParams.aspect_ratio?.values ?? base?.aspectRatios ?? []

  const refs: Partial<Record<MediaKind, number>> = { ...(base?.references ?? {}) }
  for (const k of ['image', 'video', 'audio'] as MediaKind[]) {
    const entry = inputs.find((i) => i?.type === k)
    if (!entry) continue
    const roles: string[] | undefined = entry.supported_inputs?.role?.values
    const isOnlyFrames = roles && roles.every((r) => r === 'first_frame' || r === 'last_frame')
    if (!isOnlyFrames && refs[k] == null) refs[k] = entry.max_count ?? entry.max ?? 10
  }

  // Só aceita unidades por segundo (US$ ou centavos). Tokens/megapixel/vídeo = desconhecido (nunca estimar errado).
  // Com variantes (áudio, qualidade) vale a mais cara, para não subestimar.
  // Formatos: duration_seconds_720p (HappyWan), video_output_seconds_720p (Muse), cents_per_second_output_720p.
  const pricing: Record<string, number> = {}
  const inputPricing: Record<string, number> = {}
  const resKey = (key: string) => {
    const res = key.match(/(?:^|_)(\d{3,4}p|[1-4]k)(?:_|$)/)?.[1]
    return res ? (res.endsWith('k') ? res.toUpperCase() : res) : '*'
  }
  for (const [k, v] of Object.entries(raw.pricing_skus ?? {})) {
    const key = k.toLowerCase()
    const n = parseFloat(String(v))
    if (!Number.isFinite(n) || n <= 0) continue
    // vídeo enviado (editar/estender/referência): US$ por segundo de entrada
    if (/^(input_video|video_input)_seconds/.test(key)) {
      const rk = resKey(key)
      if (n >= 0.005 && n <= 5 && (inputPricing[rk] == null || n > inputPricing[rk])) inputPricing[rk] = n
      continue
    }
    if (/input_video|video_input|video_continuation|per_image|input_image|reference_image|reference_input|minimum|megapixel|per_generation|upscale|per_video(?!_output)/.test(key)) continue
    let val: number
    if (/cents_per_(video_)?(output_)?second/.test(key)) val = n / 100
    else if (/duration_seconds|per_second|output_seconds/.test(key) && !key.includes('cents')) val = n
    else continue
    if (val < 0.005 || val > 5) continue
    const rk = resKey(key)
    if (pricing[rk] == null || val > pricing[rk]) pricing[rk] = val
  }

  const supportsAudio = raw.generate_audio ?? (outParams.generate_audio != null ? true : base?.audioOutput ?? false)
  const tasks: VideoTask[] = raw.supported_tasks ?? base?.tasks ?? ['generate']

  return withKnownFacts({
    id: raw.id,
    name: (raw.name ?? raw.id).replace(/^[^:]+:\s*/, ''),
    vendor: base?.vendor ?? (raw.name?.split(':')[0] ?? raw.id.split('/')[0]),
    description: raw.description ?? base?.description ?? '',
    // lista longa de segundos seguidos (ex.: 4, 5, ..., 30) vira intervalo: o nó mostra um controle deslizante
    durations: durationsList?.length
      ? isRun(durationsList)
        ? { min: Math.min(...durationsList), max: Math.max(...durationsList) }
        : durationsList
      : (durRange ?? base?.durations ?? { min: 1, max: 10 }),
    defaultDuration: base?.defaultDuration ?? durationsList?.[0] ?? 5,
    resolutions,
    defaultResolution: raw.default_resolution ?? outParams.resolution?.default ?? base?.defaultResolution,
    aspectRatios: aspects,
    defaultAspectRatio: base?.defaultAspectRatio ?? aspects[0],
    frameImages: raw.supported_frame_images ?? base?.frameImages ?? (hasInput('image') ? ['first_frame'] : []),
    references: refs,
    maxReferencesTotal: base?.maxReferencesTotal,
    audioOutput: !!supportsAudio,
    seed: typeof raw.seed === 'boolean' ? raw.seed : (base?.seed ?? true),
    tasks,
    qualities: raw.supported_qualities ?? base?.qualities,
    fps: base?.fps,
    pricePerSecond: Object.keys(pricing).length ? pricing : base?.pricePerSecond,
    inputVideoPricePerSecond: Object.keys(inputPricing).length ? inputPricing : base?.inputVideoPricePerSecond,
    passthrough: raw.allowed_passthrough_parameters ?? base?.passthrough,
    synced: true,
  })
}
