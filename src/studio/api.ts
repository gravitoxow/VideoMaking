// Cliente da API do Estúdio (tools/studio/api.mjs, servida pelo Vite em /local-api/studio).
import { create } from 'zustand'

export type Stage = 'idea' | 'script' | 'bible' | 'shots' | 'images' | 'videos' | 'edit' | 'publish'
export const STAGES: { id: Stage; label: string; short: string }[] = [
  { id: 'idea', label: 'Ideia', short: '1' },
  { id: 'script', label: 'Roteiro', short: '2' },
  { id: 'bible', label: 'Bíblia', short: '3' },
  { id: 'shots', label: 'Planos', short: '4' },
  { id: 'images', label: 'Imagens', short: '5' },
  { id: 'videos', label: 'Vídeos', short: '6' },
  { id: 'edit', label: 'Edição', short: '7' },
  { id: 'publish', label: 'Publicação', short: '8' },
]

export interface Ref {
  code: string
  kind: 'character' | 'location' | 'prop'
  name: string
  description: string
  lock: string
  imagePrompt: string
  image?: string
  baseImage?: string
  status?: string
  error?: string
  imageOutdated?: boolean
}

export interface LintIssue {
  shot: number
  id: string | null
  severity: 'alta' | 'media' | 'baixa'
  code: string
  problem: string
  fix: string
}

export interface Shot {
  origin?: 'manual' | 'ai'
  id: string
  title: string
  summary: string
  scene: string
  duration: number
  refs: string[]
  frameMode: 'start_image' | 'prev_last' | 'none'
  startImage?: { prompt: string; refs: string[] }
  startFrame?: string
  startStatus?: string
  continuityNote: string
  prompt: string
  audio: boolean
  dialogue: string
  postNotes: string
  status: 'todo' | 'running' | 'done' | 'error'
  progress?: number
  detail?: string
  error?: string
  videoModel?: string
  thread?: { model?: string; question: string; reply: string; prompt: string; duration?: number; dialogue?: string; summary?: string }[]
  takes?: { clip: string; model?: string; cost?: number; clipAt?: number }[]
  clip?: string
  lastFrame?: string
  jobId?: string
  cost?: number | null
  estimate?: number
  clipAt?: number
  lastFrameAt?: number
  clipDuration?: number
  warnings?: string[]
  /** erro no envio sem resposta: o vídeo pode ter sido criado */
  uncertain?: boolean
  /** o provedor encerrou o job (falhou/cancelou/expirou) */
  jobFailed?: boolean
  /** o plano anterior foi refeito: o primeiro quadro não casa mais */
  stale?: boolean
  /** mudou depois de gerado (precisa Refazer para valer) */
  edited?: boolean
}

export interface Project {
  id: string
  title: string
  updatedAt: number
  idea: {
    text: string
    aspect: string
    targetSeconds: number
    tone: string
    language: string
    logline: string
    premise?: string
    warnings?: string[]
    suggestedSeconds?: number | null
  }
  recovered?: boolean
  memory?: string
  planningLimit?: number
  sequenceThread?: { question: string; reply: string; model: string; applied?: boolean; changes: { n: number; patch: Partial<Shot> }[] }[]
  canApplySequence?: boolean
  canUndoSequence?: boolean
  continuation?: { feedback: string }
  pendingPlan?: { shots: Shot[] }
  quotes: Record<string, { price: number | null; options: { id: string; cost: number; resolution: string }[] }>
  script: string
  scriptReview?: string
  style: { look: string; negative: string }
  refs: Ref[]
  shots: Shot[]
  shotNotes?: string
  reviewNotes: { ok?: boolean; issues?: { shot: number; severity: string; problem: string; fix: string }[]; summary?: string } | never[]
  approved: Partial<Record<Stage, boolean>>
  budget: {
    limit: number
    approvedAt: number | null
    resolution: string
    audio: boolean
    reviewFirst: boolean
    reviewEach: boolean
    firstApproved?: boolean
  }
  spendLog: { model?: string; stage?: string; estimated?: boolean; at: number; kind: string; usd: number; what: string }[]
  run: { state: 'idle' | 'running' | 'paused' | 'review' | 'error' | 'done'; detail: string; task?: 'images' | 'videos'; updatedAt: number }
  publish: {
    youtubeTitle: string
    description: string
    tags: string[]
    hashtags: string
    thumbPrompt: string
    thumbText?: string
    thumbRefs: string[]
    trailerPlan: TrailerCut[]
    pinnedComment: string
  }
  editPlan?: EditPlan
  outputs: {
    film?: Out & { resolution?: string }
    trailer?: Out
    thumb?: Out & { base?: string; text?: string }
    youtube?: Out
    subtitles?: Out
    music?: string
  }
  stale?: { bible?: string; shots?: string }
  spent: number
  remaining: number
  /** piloto automático rodando */
  active: boolean
  /** qualquer operação em andamento no servidor (piloto, Diretor, imagem, montagem) */
  busy: string | null
  lint: LintIssue[]
  /** durações que o modelo de vídeo escolhido aceita */
  durations: number[]
  estimate: {
    missingRefs: number
    missingStarts: number
    uncertain: boolean
    uncovered: number
    forecast: number
    priceUnknown?: boolean
    videos: number
    videosAll: number
    images: number
    total: number
    byKind: Record<string, number>
    suggested: number
  }
}
export interface TrailerCut {
  shotId: string
  from: number
  to: number
}
export interface EditClip {
  shotId: string
  from: number
  to: number | null
  transition: 'cut' | 'fade' | 'dissolve'
  transitionSec: number
}
export interface EditCard {
  text: string
  sub: string
  seconds: number
}
export interface EditPlan {
  clips: EditClip[]
  titleCard: EditCard | null
  endCard: EditCard | null
  fade: number
  music: { mood: string; volume: number }
  notes: string
}
export interface VideoModel {
  id: string
  name: string
  vendor: string
  description: string
  created: number | null
  durations: { min: number; max: number; list?: number[] }
  resolutions: string[]
  aspects: string[]
  frames: string[]
  refImages: number | null
  audio: boolean
  price: Record<string, number>
  priceRaw?: Record<string, string> | null
  priceApprox?: boolean
  badges: string[]
  studioCompatible: boolean
}
export interface TextModel {
  id: string
  name: string
  created: number
  promptPrice: number
  completionPrice: number
  badges?: string[]
  note?: string
}
interface Out {
  file: string
  duration?: number
  at: number
}

export interface Settings {
  editorModel: string
  directorPreset: 'balanced' | 'max'
  directorFast: string
  directorSmart: string
  videoModel: string
  imageProvider: 'openrouter' | 'gemini'
  imageModelOpenrouter: string
  imageModelGemini: string
  frameProvider: '' | 'gemini' | 'openrouter'
  frameModel: string
  frameCostUsd: number
  imageCostUsd: number
}

export interface ProjectSummary {
  id: string
  title: string
  updatedAt: number
  shots: number
  done: number
  spent: number
  runState?: string
  cover?: string
  aspect?: string
  seconds?: number
  finished?: boolean
  exports?: (Out & { kind: 'film' | 'trailer'; resolution?: string })[]
}

const BASE = '/local-api/studio'

export async function call<T = Project>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(res.ok ? 'resposta inválida' : `Servidor local indisponível (${res.status}). Feche e abra o VideoMaking de novo.`)
  }
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `erro ${res.status}`)
  return data as T
}

export const fileUrl = (p: Pick<Project, 'id' | 'updatedAt'>, rel?: string, v?: number) =>
  rel ? `${BASE}/projects/${p.id}/file?p=${encodeURIComponent(rel)}&v=${v ?? p.updatedAt}` : ''
export const downloadUrl = (p: Pick<Project, 'id' | 'updatedAt'>, rel: string) => `${fileUrl(p, rel)}&download=1`
export const shotIndex = (p: Project, id: string) => p.shots.findIndex((s) => s.id === id)

export function readFileAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Não consegui ler o arquivo.'))
    r.readAsDataURL(f)
  })
}

export interface Roles {
  fast: string
  smart: string
  editor: string
}

interface StudioState {
  settings: Settings | null
  roles: Roles | null
  models: TextModel[]
  featured: TextModel[]
  imageModels: { id: string; name: string; references: boolean; created: number }[]
  hasGeminiKey: boolean
  videoModels: VideoModel[]
  loadModels: (force?: boolean) => Promise<void>
  saveSettings: (patch: Partial<Settings> & { geminiKey?: string }) => Promise<void>
  view: 'canvas' | 'studio'
  setView: (v: 'canvas' | 'studio') => void
  projectId: string | null
  project: Project | null
  stage: Stage
  setStage: (s: Stage) => void
  open: (id: string | null, loaded?: Project) => Promise<void>
  set: (p: Project) => void
  refresh: () => Promise<void>
  busy: string | null
  saving: boolean
  saveFailed: boolean
  setBusy: (b: string | null) => void
}

let catalogRequest = 0
export const useStudio = create<StudioState>((set, get) => ({
  settings: null,
  roles: null,
  models: [],
  featured: [],
  imageModels: [],
  hasGeminiKey: false,
  videoModels: [],
  loadModels: async (force) => {
    const request = ++catalogRequest
    const [st, vm, tm] = await Promise.allSettled([
      call<{ settings: Settings; hasGeminiKey: boolean }>('GET', '/settings'),
      call<{ models: VideoModel[] }>('GET', `/video-models${force ? '?refresh=1' : ''}`),
      call<{
        images: { id: string; name: string; references: boolean; created: number }[]
        models: TextModel[]
        featured: TextModel[]
        roles: Roles
      }>('GET', '/models'),
    ])
    if (request !== catalogRequest) return
    set({
      ...(st.status === 'fulfilled' ? { settings: st.value.settings, hasGeminiKey: st.value.hasGeminiKey } : {}),
      ...(vm.status === 'fulfilled' ? { videoModels: vm.value.models } : {}),
      ...(tm.status === 'fulfilled'
        ? { imageModels: tm.value.images ?? [], models: tm.value.models, featured: tm.value.featured, roles: tm.value.roles }
        : {}),
    })
  },
  saveSettings: async (patch) => {
    const r = await call<{ settings: Settings }>('POST', '/settings', patch)
    set({ settings: r.settings })
    await Promise.all([get().loadModels(), get().refresh()])
  },
  view: localStorage.getItem('vm-view') === 'canvas' ? 'canvas' : 'studio',
  setView: (v) => {
    localStorage.setItem('vm-view', v)
    set({ view: v })
  },
  projectId: localStorage.getItem('vm-project'),
  project: null,
  stage: 'idea',
  setStage: (stage) => set({ stage }),
  saving: false,
  saveFailed: false,
  busy: null,
  setBusy: (busy) => set({ busy }),
  set: (project) => set({ project }),
  open: async (id, loaded) => {
    if (!id) {
      localStorage.removeItem('vm-project')
      set({ projectId: null, project: null })
      return
    }
    const project = loaded ?? (await call<Project>('GET', `/projects/${id}`))
    localStorage.setItem('vm-project', id)
    set({ saving: false, saveFailed: false, projectId: id, project, stage: suggestStage(project) })
  },
  refresh: async () => {
    const id = get().projectId
    if (!id) return
    try {
      const project = await call('GET', `/projects/${id}`)
      if (get().projectId === id && (get().project?.updatedAt ?? 0) <= project.updatedAt) set({ project })
    } catch {
      /* servidor reiniciando */
    }
  },
}))

/** Em qual etapa o projeto está (primeira que ainda não foi aprovada). */
export function suggestStage(p: Project): Stage {
  if (p.active && p.run.task) return p.run.task
  if (p.pendingPlan || p.continuation) return 'shots'
  for (const s of STAGES.slice(0, 4)) if (!p.approved[s.id]) return s.id
  if (p.refs.some((r) => !r.image) || p.shots.some((s) => s.frameMode === 'start_image' && !s.startFrame)) return 'images'
  if (p.shots.some((s) => s.status !== 'done')) return 'videos'
  if (!p.outputs.film) return 'edit'
  return 'publish'
}

/** O próximo passo do projeto, em português, para o botão "Próximo passo" no topo. */
export function nextAction(p: Project): { stage: Stage; label: string; tone?: 'warn' | 'bad' | 'ok' } {
  const high = p.lint.filter((x) => x.severity === 'alta').length
  if (p.pendingPlan || p.continuation) return { stage: 'shots', label: 'Continuar planos salvos' }
  if (!p.idea.text.trim()) return { stage: 'idea', label: 'Escreva a ideia do curta' }
  if (!p.approved.idea) return { stage: 'idea', label: 'Aprove a ideia' }
  if (!p.script.trim()) return { stage: 'script', label: 'Crie o roteiro' }
  if (!p.approved.script) return { stage: 'script', label: 'Revise e aprove o roteiro' }
  if (!p.refs.length) return { stage: 'bible', label: 'Crie personagens e cenários' }
  if (!p.approved.bible) return { stage: 'bible', label: 'Aprove personagens e cenários' }
  if (!p.shots.length) return { stage: 'shots', label: 'Planeje as cenas' }
  if (high) return { stage: 'shots', label: `Resolva ${high} problema${high > 1 ? 's' : ''} grave${high > 1 ? 's' : ''} nos planos`, tone: 'bad' }
  if (!p.approved.shots) return { stage: 'shots', label: 'Aprove os planos' }
  if (!p.budget.approvedAt) return { stage: 'images', label: 'Aprove o orçamento' }
  const imgs = p.refs.filter((r) => !r.image).length + p.shots.filter((s) => s.frameMode === 'start_image' && !s.startFrame).length
  if (imgs) return { stage: 'images', label: `Gere as imagens que faltam (${imgs})` }
  if (p.run.state === 'review' && !p.active) return { stage: 'videos', label: 'Veja o 1º plano e continue', tone: 'warn' }
  const err = p.shots.findIndex((s) => s.status === 'error')
  if (err >= 0) return { stage: 'videos', label: `Resolva o plano ${err + 1}`, tone: 'bad' }
  const todo = p.shots.filter((s) => s.status !== 'done').length
  if (todo) return { stage: 'videos', label: p.active ? 'Gerando os vídeos…' : `Gere os vídeos (${todo} plano${todo > 1 ? 's' : ''})` }
  if (p.shots.some((s) => s.stale || s.edited)) return { stage: 'videos', label: 'Refaça os planos marcados', tone: 'warn' }
  if (!p.outputs.film) return { stage: 'edit', label: 'Monte o filme' }
  if (!p.outputs.thumb) return { stage: 'publish', label: 'Faça a thumbnail' }
  if (!p.publish.youtubeTitle) return { stage: 'publish', label: 'Gere o texto do YouTube' }
  return { stage: 'publish', label: 'Pronto para publicar', tone: 'ok' }
}

export type StageState = 'empty' | 'draft' | 'approved' | 'running' | 'done' | 'error'

export function stageState(p: Project, s: Stage): StageState {
  switch (s) {
    case 'idea':
      return p.approved.idea ? 'approved' : p.idea.text || p.idea.logline ? 'draft' : 'empty'
    case 'script':
      return p.approved.script ? 'approved' : p.script ? 'draft' : 'empty'
    case 'bible':
      return p.approved.bible ? 'approved' : p.refs.length ? 'draft' : 'empty'
    case 'shots':
      if (p.lint.some((x) => x.severity === 'alta')) return 'error'
      return p.approved.shots ? 'approved' : p.shots.length ? 'draft' : 'empty'
    case 'images': {
      if (p.refs.some((r) => r.status === 'error') || p.shots.some((s) => s.startStatus === 'error')) return 'error'
      if (p.active && p.run.task === 'images') return 'running'
      if (!p.refs.length && !p.shots.some((s) => s.frameMode === 'start_image')) return 'empty'
      return p.refs.every((r) => r.image) && p.shots.every((x) => x.frameMode !== 'start_image' || x.startFrame) ? 'done' : 'draft'
    }
    case 'videos': {
      if (p.shots.some((x) => x.status === 'error')) return 'error'
      if (p.shots.some((x) => x.status === 'running')) return 'running'
      if (!p.shots.length) return 'empty'
      const d = p.shots.filter((x) => x.status === 'done').length
      return d === p.shots.length ? 'done' : d > 0 ? 'draft' : 'empty'
    }
    case 'edit':
      return p.outputs.film ? 'done' : 'empty'
    case 'publish':
      return p.outputs.thumb && p.outputs.youtube ? 'done' : p.publish.youtubeTitle ? 'draft' : 'empty'
  }
}

export const rateOf = (m: VideoModel | undefined, res: string) => {
  const p = m?.price ?? {}
  return p[res.toLowerCase()] ?? p['*'] ?? null
}

/** "2–45s por plano" ou "5, 10 ou 15s por plano". */
export function durationLabel(d: { min: number; max: number; list?: number[] }) {
  const l = d.list
  if (!l || l.length === 0) return d.min === d.max ? `${d.max}s por plano` : `${d.min}–${d.max}s por plano`
  if (l.length <= 4) return `${l.join(', ')}s por plano`
  const consecutive = l.every((x, i) => i === 0 || x - l[i - 1] <= 1)
  return consecutive ? `${l[0]}–${l[l.length - 1]}s por plano` : `${l[0]}–${l[l.length - 1]}s (${l.length} opções)`
}
