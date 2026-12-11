// Cliente da API do Estúdio (tools/studio/api.mjs, servida pelo Vite em /local-api/studio).
import { create } from 'zustand'

export type Stage = 'idea' | 'script' | 'bible' | 'shots' | 'images' | 'videos' | 'edit' | 'publish'
export const STAGES: { id: Stage; label: string; short: string }[] = [
  { id: 'idea', label: 'Ideia', short: '1' },
  { id: 'script', label: 'Roteiro', short: '2' },
  { id: 'bible', label: 'Personagens e cenários', short: '3' },
  { id: 'shots', label: 'Shots', short: '4' },
  { id: 'images', label: 'Imagens', short: '5' },
  { id: 'videos', label: 'Vídeos', short: '6' },
  { id: 'edit', label: 'Edição', short: '7' },
  { id: 'publish', label: 'Thumb e YouTube', short: '8' },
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
}

export interface Shot {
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
  clip?: string
  lastFrame?: string
  jobId?: string
  cost?: number | null
  estimate?: number
}

export interface Project {
  id: string
  title: string
  updatedAt: number
  idea: { text: string; aspect: string; targetSeconds: number; tone: string; language: string; logline: string; premise?: string; warnings?: string[] }
  script: string
  scriptReview?: string
  style: { look: string; negative: string }
  refs: Ref[]
  shots: Shot[]
  shotNotes?: string
  reviewNotes: { ok?: boolean; issues?: { shot: number; severity: string; problem: string; fix: string }[]; summary?: string } | never[]
  approved: Partial<Record<Stage, boolean>>
  budget: { limit: number; approvedAt: number | null; resolution: string; audio: boolean; reviewFirst: boolean; reviewEach: boolean; firstApproved?: boolean }
  spendLog: { at: number; kind: string; usd: number; what: string }[]
  run: { state: 'idle' | 'running' | 'paused' | 'review' | 'error' | 'done'; detail: string; task?: 'images' | 'videos'; updatedAt: number }
  publish: { youtubeTitle: string; description: string; tags: string[]; hashtags: string; thumbPrompt: string; thumbRefs: string[]; trailerPlan: { shot: number; from: number; to: number }[]; pinnedComment: string }
  outputs: { film?: Out; trailer?: Out; thumb?: Out; youtube?: Out; music?: string }
  spent: number
  remaining: number
  active: boolean
  estimate: { videos: number; images: number; total: number }
}
interface Out {
  file: string
  duration?: number
  at: number
}

export interface Settings {
  directorPreset: 'cheap' | 'balanced' | 'max'
  directorFast: string
  directorSmart: string
  videoModel: string
  imageProvider: 'openrouter' | 'gemini'
  imageModelOpenrouter: string
  imageModelGemini: string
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
}

const BASE = '/local-api/studio'

export async function call<T = Project>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(res.ok ? 'resposta inválida' : `Servidor local indisponível (${res.status}). Reinicie o app com iniciar.bat.`)
  }
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `erro ${res.status}`)
  return data as T
}

export const fileUrl = (p: Project, rel?: string, v?: number) => (rel ? `${BASE}/projects/${p.id}/file?p=${encodeURIComponent(rel)}&v=${v ?? p.updatedAt}` : '')

export function readFileAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Não consegui ler o arquivo.'))
    r.readAsDataURL(f)
  })
}

interface StudioState {
  view: 'canvas' | 'studio'
  setView: (v: 'canvas' | 'studio') => void
  projectId: string | null
  project: Project | null
  stage: Stage
  setStage: (s: Stage) => void
  open: (id: string | null) => Promise<void>
  set: (p: Project) => void
  refresh: () => Promise<void>
  busy: string | null
  setBusy: (b: string | null) => void
}

export const useStudio = create<StudioState>((set, get) => ({
  view: (localStorage.getItem('vm-view') as 'canvas' | 'studio') || 'canvas',
  setView: (v) => {
    localStorage.setItem('vm-view', v)
    set({ view: v })
  },
  projectId: localStorage.getItem('vm-project'),
  project: null,
  stage: 'idea',
  setStage: (stage) => set({ stage }),
  busy: null,
  setBusy: (busy) => set({ busy }),
  set: (project) => set({ project }),
  open: async (id) => {
    if (!id) {
      localStorage.removeItem('vm-project')
      set({ projectId: null, project: null })
      return
    }
    localStorage.setItem('vm-project', id)
    const project = await call('GET', `/projects/${id}`)
    set({ projectId: id, project, stage: suggestStage(project) })
  },
  refresh: async () => {
    const id = get().projectId
    if (!id) return
    try {
      set({ project: await call('GET', `/projects/${id}`) })
    } catch {
      /* servidor reiniciando */
    }
  },
}))

/** Em qual etapa o projeto está (primeira que ainda não foi aprovada). */
export function suggestStage(p: Project): Stage {
  for (const s of STAGES.slice(0, 4)) if (!p.approved[s.id]) return s.id
  if (p.refs.some((r) => !r.image) || p.shots.some((s) => s.frameMode === 'start_image' && !s.startFrame)) return 'images'
  if (p.shots.some((s) => s.status !== 'done')) return 'videos'
  if (!p.outputs.film) return 'edit'
  return 'publish'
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
      return p.approved.shots ? 'approved' : p.shots.length ? 'draft' : 'empty'
    case 'images': {
      if (p.refs.some((r) => r.status === 'error')) return 'error'
      if (p.run.state === 'running' && p.active && p.refs.some((r) => !r.image)) return 'running'
      if (!p.refs.length) return 'empty'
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
