// Destaques do seletor de modelos: mais usados, mais bem avaliados e lançamentos.
import { takesSource, type VideoModelSpec } from './models.ts'

const DAY = 24 * 60 * 60_000
const NEW_DAYS = 30

/** Última ordem conhecida de openrouter.ai/rankings/video. O app busca a atual pela API local. */
export const RANKING_SNAPSHOT = {
  at: Date.UTC(2026, 11, 21),
  ids: [
    'alibaba/wan-3.0', 'google/veo-3.1-lite', 'x-ai/grok-imagine-video-1.5-lite', 'meta/muse-video-2', 'alibaba/happywan',
    'heygen/heygen-video-1', 'google/gemini-omni-1.2-flash', 'bytedance/seedance-2.5', 'google/veo-3.1-fast', 'bytedance/seedance-2.0-mini',
  ],
}

/**
 * Notas (Elo) da Artificial Analysis em 21/12/2026: votos às cegas em pares de vídeos, texto para vídeo com áudio.
 * Só entram modelos que estão na OpenRouter. Quem não aparece aqui ainda não tem nota, o que não quer dizer que seja ruim.
 * https://artificialanalysis.ai/video/leaderboard/text-to-video
 */
export const QUALITY: Record<string, number> = {
  'meta/muse-video-2': 1260,
  'alibaba/happywan': 1197,
  'alibaba/wan-3.0': 1169,
  'minimax/hailuo-3': 1161,
  'bytedance/seedance-2.5': 1151,
  'minimax/hailuo-3-max': 1148,
  'google/gemini-omni-1.2-flash': 1148,
  'heygen/heygen-video-1': 1146,
  'bytedance/seedance-2.0': 1135,
  'black-forest-labs/flux-3-video': 1135,
  'google/gemini-omni-1.1-flash': 1120,
  'bytedance/seedance-2.5-flash': 1117,
  'black-forest-labs/flux-3-1-video': 1095,
  'x-ai/grok-imagine-video-1.5': 1048,
  'alibaba/happyhorse-1.1': 1044,
  'alibaba/happyhorse-1.0': 1029,
}
export const QUALITY_DATE = '21/12/2026'

export const isNew = (m: VideoModelSpec, now = Date.now()) => !!m.created && now - m.created * 1000 < NEW_DAYS * DAY

export interface Section {
  title: string
  note?: string
  models: VideoModelSpec[]
}

/** Seções da aba Destaques. Cada modelo aparece uma vez só, na primeira seção em que se encaixa. */
export function highlights(list: VideoModelSpec[], ranking: string[], now = Date.now()): Section[] {
  const left = new Set(list)
  const take = (candidates: (VideoModelSpec | undefined)[], n: number) => {
    const out = candidates.filter((m): m is VideoModelSpec => !!m && left.has(m)).slice(0, n)
    out.forEach((m) => left.delete(m))
    return out
  }
  const byId = new Map(list.map((m) => [m.id, m]))
  return [
    { title: 'Mais usados', note: 'pedidos da semana na OpenRouter', models: take(ranking.map((id) => byId.get(id)), 6) },
    { title: 'Mais bem avaliados', note: `votação da Artificial Analysis, ${QUALITY_DATE}`, models: take([...list].filter((m) => QUALITY[m.id]).sort((a, b) => QUALITY[b.id] - QUALITY[a.id]), 5) },
    { title: 'Lançamentos', note: `últimos ${NEW_DAYS} dias`, models: take([...list].filter((m) => isNew(m, now)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)), 8) },
  ].filter((s) => s.models.length)
}

/** O que o modelo faz, em poucas palavras. */
export function modelKind(m: VideoModelSpec): string {
  if (m.upscale) return 'Aumenta a resolução de um vídeo'
  if (m.requires?.includes('audio')) return 'Foto que fala com o seu áudio'
  if (m.requires?.includes('video')) return 'Edita um vídeo pronto'
  if (m.requires?.includes('image')) return 'Anima uma imagem'
  return takesSource(m) ? 'Gera e edita vídeo' : 'Gera vídeo'
}
