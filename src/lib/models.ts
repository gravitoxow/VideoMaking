// Registro de modelos de vídeo. Cada modelo descreve o que aceita (entradas e parâmetros),
// e a UI se adapta sozinha. O catálogo completo vem da OpenRouter e se atualiza sozinho (src/lib/catalog.ts).
// BUILTIN_MODELS vale sem internet e guarda os fatos que a API não informa.
import { cleanDurations, outputFlags, parsePricing } from '../../tools/lib/videoCatalog.mjs'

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
  /** Preço por segundo sem áudio e com referências, quando o modelo cobra diferente. */
  silentPricePerSecond?: Record<string, number>
  referencePricePerSecond?: Record<string, number>
  /** US$ por imagem enviada (quadro ou referência) e valor mínimo por pedido. */
  imageFee?: number
  minimumCost?: number
  /** Preço convertido de tokens: é uma aproximação. */
  priceApprox?: boolean
  /** Lançamento na OpenRouter (segundos Unix). */
  created?: number
  /** Entradas obrigatórias além do que o usuário escolher ligar. */
  requires?: (MediaKind | 'text')[]
  /** O modelo não recebe duração: o vídeo sai do tamanho do áudio ou do vídeo enviado. */
  lengthFrom?: 'audio' | 'video'
  /** Modelos de ampliação: fator e níveis de criatividade. */
  upscale?: { min: number; max: number }
  creativity?: number[]
  /** true = a API não informa quantas referências cabem (o número é só um teto do app). */
  refLimitUnknown?: boolean
  /** true = a API não confirma que o modelo usa imagens de referência. */
  refsUnconfirmed?: boolean
  /** Não está no catálogo: saiu da OpenRouter ou ainda não foi carregado. */
  missing?: boolean
  /** true quando veio da API (sincronizado), false = definido aqui. */
  synced?: boolean
}

const COMMON_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']

// Preços conferidos na OpenRouter (GET /api/v1/videos/models) em 21/12/2026. O catálogo sincronizado traz os atuais.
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
    resolutions: ['480p', '720p', '1080p', '4K'],
    pricePerSecond: { '480p': 0.068, '720p': 0.14, '1080p': 0.28, '4k': 0.51 },
    inputVideoPricePerSecond: { '480p': 0.0408, '720p': 0.084, '1080p': 0.168, '4k': 0.31 },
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
  if (!resolution) return p['*'] ?? Math.max(...Object.values(p))
  return p[resolution.toLowerCase()] ?? p[resolution] ?? p['*']
}

export interface CostExtras {
  /** false = pedido sem áudio */
  audio?: boolean
  /** há referências ligadas */
  references?: boolean
  /** imagens enviadas (quadros e referências) */
  images?: number
}

/** US$ por segundo gerado, na variante certa (sem áudio, com referências). null = desconhecido. */
export function pricePerSecond(m: VideoModelSpec, resolution: string | undefined, x: CostExtras = {}): number | null {
  const full = rateFor(m.pricePerSecond, resolution)
  if (full == null) return null
  if (x.references) return Math.max(full, rateFor(m.referencePricePerSecond, resolution) ?? 0)
  // sem o preço mudo desta resolução, fica o cheio (nunca subestimar)
  return x.audio === false ? (rateFor(m.silentPricePerSecond, resolution) ?? full) : full
}

/**
 * Estimativa em US$: segundos gerados x preço da resolução, mais os segundos de vídeo enviados (vídeo base de
 * editar/estender e referências de vídeo) e as imagens, quando o modelo cobra por eles. null = preço desconhecido.
 */
export function estimateCost(m: VideoModelSpec, resolution: string | undefined, seconds: number, inputVideoSeconds = 0, x: CostExtras = {}): number | null {
  const rate = pricePerSecond(m, resolution, x)
  if (rate == null) return null
  const inRate = inputVideoSeconds > 0 ? rateFor(m.inputVideoPricePerSecond, resolution) : undefined
  return Math.max(m.minimumCost ?? 0, rate * seconds + (inRate ?? 0) * inputVideoSeconds + (m.imageFee ?? 0) * (x.images ?? 0))
}

/** Altura em linhas, para ordenar e achar a mais próxima. */
const lines = (r: string) => ({ '1k': 1024, '2k': 1440, '4k': 2160 })[r.toLowerCase()] ?? (parseInt(r, 10) || 0)

/** A resolução do modelo mais próxima da pedida (para trocar de modelo e comparar preços). */
export function nearestResolution(m: VideoModelSpec, wanted?: string): string | undefined {
  if (!m.resolutions.length) return undefined
  const same = m.resolutions.find((r) => r.toLowerCase() === wanted?.toLowerCase())
  if (same) return same
  if (!wanted) return m.defaultResolution ?? m.resolutions[0]
  const w = lines(wanted)
  return [...m.resolutions].sort((a, b) => Math.abs(lines(a) - w) - Math.abs(lines(b) - w))[0]
}

/** A duração do modelo mais próxima da pedida. */
export function nearestDuration(m: VideoModelSpec, wanted: number): number {
  const b = durationBounds(m)
  if (b.list?.length) return [...b.list].sort((x, y) => Math.abs(x - wanted) - Math.abs(y - wanted) || x - y)[0]
  return Math.min(b.max, Math.max(b.min, wanted))
}

/** Modelos que transformam um vídeo pronto (editar, estender, ampliar) têm a entrada "Vídeo base". */
export const takesSource = (m: VideoModelSpec) => !!m.requires?.includes('video') || m.tasks.some((t) => t !== 'generate')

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
    seed: known.seed && spec.seed,
    audioAlways: known.audioAlways ?? spec.audioAlways,
    citation: known.citation ?? spec.citation,
    editsByReference: known.editsByReference ?? spec.editsByReference,
    maxInputVideoSeconds: known.maxInputVideoSeconds ?? spec.maxInputVideoSeconds,
    pricePerSecond: spec.pricePerSecond && Object.keys(spec.pricePerSecond).length ? spec.pricePerSecond : known.pricePerSecond,
    inputVideoPricePerSecond:
      spec.inputVideoPricePerSecond && Object.keys(spec.inputVideoPricePerSecond).length ? spec.inputVideoPricePerSecond : known.inputVideoPricePerSecond,
    fps: spec.fps ?? known.fps,
    refLimitUnknown: false,
    refsUnconfirmed: false,
  }
}

// ---------- Conversão do formato da API (/api/v1/videos/models) ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

/** true para uma lista longa de inteiros seguidos (4, 5, 6, ...). */
function isRun(list: number[]): boolean {
  const l = [...list].sort((a, b) => a - b)
  return l.length > 7 && l.every((v, i) => i === 0 || v === l[i - 1] + 1)
}

// Modelos em que a documentação da OpenRouter mostra imagem de referência, mas o catálogo não deixa claro.
const TAKES_IMAGE_REFS = /^(google\/veo-3\.1(-fast)?|x-ai\/grok-imagine-video(-1\.5)?|alibaba\/happyhorse-1\.[01]|google\/gemini-omni.*)$/

export function specFromApi(raw: Any, base?: VideoModelSpec): VideoModelSpec {
  const outParams = (raw.output_modalities ?? []).find((o: Any) => o?.type === 'video')?.supported_parameters ?? {}
  const inputs: Any[] = raw.input_modalities ?? []
  const entryOf = (t: string) => inputs.find((i) => i?.type === t)
  const rolesOf = (e: Any): string[] | undefined => e?.supported_inputs?.role?.values
  const requires: (MediaKind | 'text')[] = raw.required_input_modalities ?? []

  const durationsList = cleanDurations(raw.supported_durations ?? (outParams.duration?.type === 'enum' ? outParams.duration.values : undefined))
  const durRange =
    outParams.duration && outParams.duration.min != null && outParams.duration.max != null
      ? { min: outParams.duration.min, max: outParams.duration.max }
      : undefined
  const lengthFrom = durationsList?.length || durRange ? undefined : requires.includes('audio') ? 'audio' : requires.includes('video') ? 'video' : undefined

  const resolutions = [...((raw.supported_resolutions ?? outParams.resolution?.values ?? base?.resolutions ?? []) as string[])].sort((a, b) => lines(a) - lines(b))
  const aspects: string[] = raw.supported_aspect_ratios ?? outParams.aspect_ratio?.values ?? base?.aspectRatios ?? []

  const refs: Partial<Record<MediaKind, number>> = { ...(base?.references ?? {}) }
  let refLimitUnknown = false
  for (const k of ['image', 'video', 'audio'] as MediaKind[]) {
    const entry = entryOf(k)
    // quem só transforma um vídeo recebe o vídeo pela entrada "Vídeo base"
    if (!entry || refs[k] != null || (k === 'video' && requires.includes('video'))) continue
    const limit = entry.max_count ?? entry.max
    if (limit == null) refLimitUnknown = true
    refs[k] = limit ?? 10
  }
  // A API só lista os papéis de quadro para imagens, mesmo nos modelos que aceitam referência. Quem recebe vídeo ou
  // áudio de referência também recebe imagem; nos outros, só com confirmação da documentação.
  const image = entryOf('image')
  const roles = rolesOf(image)
  const refsUnconfirmed =
    !!image && !base && !!roles?.length && roles.every((r) => r === 'first_frame' || r === 'last_frame') && !refs.video && !refs.audio && !TAKES_IMAGE_REFS.test(raw.id)

  const p = parsePricing(raw.pricing_skus, resolutions)
  const some = (t: Record<string, number>) => (Object.keys(t).length ? t : undefined)
  const flags = outputFlags(raw)
  const tasks: VideoTask[] = raw.supported_tasks ?? base?.tasks ?? ['generate']
  const frames: FrameType[] =
    raw.supported_frame_images ??
    (raw.supported_frame_images === null ? [] : (base?.frameImages ?? (image ? ['first_frame'] : [])))
  const pick = base?.defaultDuration ?? 5

  return withKnownFacts({
    id: raw.id,
    name: (raw.name ?? raw.id).replace(/^[^:]+:\s*/, ''),
    vendor: base?.vendor ?? (raw.name?.includes(':') ? raw.name.split(':')[0] : raw.id.split('/')[0]),
    // descrições vêm com markdown cru
    description: String(raw.description ?? base?.description ?? '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]+/g, ''),
    // lista longa de segundos seguidos (ex.: 4, 5, ..., 30) vira intervalo: o nó mostra um controle deslizante
    durations: durationsList?.length
      ? isRun(durationsList)
        ? { min: durationsList[0], max: durationsList[durationsList.length - 1] }
        : durationsList
      : (durRange ?? base?.durations ?? { min: 1, max: 10 }),
    defaultDuration: durationsList?.length ? [...durationsList].sort((a, b) => Math.abs(a - pick) - Math.abs(b - pick))[0] : pick,
    lengthFrom,
    resolutions,
    defaultResolution: raw.default_resolution ?? outParams.resolution?.default ?? base?.defaultResolution ?? resolutions.find((r) => r === '720p') ?? resolutions[0],
    aspectRatios: aspects,
    defaultAspectRatio: base?.defaultAspectRatio ?? (aspects.includes('16:9') ? '16:9' : aspects[0]),
    frameImages: frames,
    references: refs,
    refLimitUnknown,
    refsUnconfirmed,
    maxReferencesTotal: base?.maxReferencesTotal,
    audioOutput: flags.audio || (raw.generate_audio == null && !!base?.audioOutput),
    audioAlways: flags.audioAlways || undefined,
    seed: flags.seed,
    tasks,
    requires,
    upscale: raw.upscale_factor ? { min: raw.upscale_factor.min ?? 1, max: raw.upscale_factor.max ?? 4 } : undefined,
    creativity: raw.creativity ?? undefined,
    qualities: raw.supported_qualities ?? base?.qualities,
    fps: base?.fps,
    pricePerSecond: some(p.price) ?? base?.pricePerSecond,
    silentPricePerSecond: some(p.silent),
    referencePricePerSecond: some(p.reference),
    inputVideoPricePerSecond: some(p.input) ?? base?.inputVideoPricePerSecond,
    imageFee: p.imageFee || undefined,
    minimumCost: p.minimum || undefined,
    priceApprox: p.approx || undefined,
    passthrough: raw.allowed_passthrough_parameters ?? base?.passthrough,
    created: raw.created ?? undefined,
    synced: true,
  })
}

/** Ficha vazia para um modelo que não está no catálogo: o nó avisa em vez de gerar em outro modelo. */
export function missingModel(id: string): VideoModelSpec {
  return {
    id,
    name: id.split('/').pop() || 'Modelo desconhecido',
    vendor: id.split('/')[0] ?? '',
    description: '',
    durations: { min: 1, max: 60 },
    defaultDuration: 5,
    resolutions: [],
    aspectRatios: [],
    frameImages: ['first_frame', 'last_frame'],
    references: { image: 50, video: 10, audio: 10 },
    audioOutput: false,
    seed: false,
    tasks: ['generate', 'edit', 'extend'],
    missing: true,
  }
}
