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
  passthrough?: string[]
  /** true quando veio da API (sincronizado), false = definido aqui. */
  synced?: boolean
}

const COMMON_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']

export const BUILTIN_MODELS: VideoModelSpec[] = [
  {
    id: 'alibaba/happywan',
    name: 'HappyWan',
    vendor: 'Alibaba',
    description:
      'Modelo all-in-one da Alibaba: texto→vídeo, imagem→vídeo (primeiro/último quadro), referências (até 50 imagens, 10 vídeos, 10 áudios), edição e extensão. Até 45 s a 24 fps, com áudio opcional.',
    durations: { min: 1, max: 45 },
    defaultDuration: 5,
    resolutions: ['480p', '720p', '1080p'],
    defaultResolution: '720p',
    aspectRatios: COMMON_ASPECTS,
    defaultAspectRatio: '16:9',
    frameImages: ['first_frame', 'last_frame'],
    references: { image: 50, video: 10, audio: 10 },
    maxReferencesTotal: 70,
    audioOutput: true,
    seed: true,
    tasks: ['generate', 'edit', 'extend'],
    fps: 24,
    pricePerSecond: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
  },
  {
    id: 'alibaba/happywan-prime',
    name: 'HappyWan Prime',
    vendor: 'Alibaba',
    description: 'Variante mais rápida do HappyWan, com as mesmas entradas.',
    durations: { min: 1, max: 45 },
    defaultDuration: 5,
    resolutions: ['480p', '720p', '1080p'],
    defaultResolution: '720p',
    aspectRatios: COMMON_ASPECTS,
    defaultAspectRatio: '16:9',
    frameImages: ['first_frame', 'last_frame'],
    references: { image: 50, video: 10, audio: 10 },
    maxReferencesTotal: 70,
    audioOutput: true,
    seed: true,
    tasks: ['generate', 'edit', 'extend'],
    fps: 24,
    pricePerSecond: { '*': 0.068 },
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

export function estimateCost(m: VideoModelSpec, resolution: string | undefined, seconds: number): number | null {
  const p = m.pricePerSecond
  if (!p) return null
  const rate = (resolution ? p[resolution] : undefined) ?? p['*'] ?? (resolution ? undefined : Math.max(...Object.values(p)))
  return rate != null ? rate * seconds : null
}

// ---------- Conversão do formato da API (/api/v1/videos/models) ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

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
  const pricing: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw.pricing_skus ?? {})) {
    const key = k.toLowerCase()
    const n = parseFloat(String(v))
    if (!Number.isFinite(n) || n <= 0) continue
    if (/input_video|video_input|video_continuation|per_image|input_image|reference_image|reference_input|minimum|megapixel|per_generation|upscale|per_video(?!_output)/.test(key)) continue
    let val: number
    if (/cents_per_(video_)?(output_)?second/.test(key)) val = n / 100
    else if (/duration_seconds|per_second/.test(key) && !key.includes('cents')) val = n
    else continue
    if (val < 0.005 || val > 5) continue
    const res = key.match(/(?:^|_)(\d{3,4}p|[1-4]k)(?:_|$)/)?.[1]
    const rk = res ? (res.endsWith('k') ? res.toUpperCase() : res) : '*'
    if (pricing[rk] == null || val > pricing[rk]) pricing[rk] = val
  }

  const supportsAudio = raw.generate_audio ?? (outParams.generate_audio != null ? true : base?.audioOutput ?? false)
  const tasks: VideoTask[] = raw.supported_tasks ?? base?.tasks ?? ['generate']

  return {
    id: raw.id,
    name: (raw.name ?? raw.id).replace(/^[^:]+:\s*/, ''),
    vendor: base?.vendor ?? (raw.name?.split(':')[0] ?? raw.id.split('/')[0]),
    description: raw.description ?? base?.description ?? '',
    durations: durationsList?.length ? durationsList : durRange ?? base?.durations ?? { min: 1, max: 10 },
    defaultDuration: base?.defaultDuration ?? durationsList?.[0] ?? 5,
    resolutions,
    defaultResolution: raw.default_resolution ?? outParams.resolution?.default ?? base?.defaultResolution,
    aspectRatios: aspects,
    defaultAspectRatio: base?.defaultAspectRatio ?? aspects[0],
    frameImages: raw.supported_frame_images ?? base?.frameImages ?? (hasInput('image') ? ['first_frame'] : []),
    references: refs,
    maxReferencesTotal: base?.maxReferencesTotal,
    audioOutput: !!supportsAudio,
    seed: base?.seed ?? true,
    tasks,
    qualities: raw.supported_qualities ?? base?.qualities,
    fps: base?.fps,
    pricePerSecond: Object.keys(pricing).length ? pricing : base?.pricePerSecond,
    passthrough: raw.allowed_passthrough_parameters ?? base?.passthrough,
    synced: true,
  }
}
