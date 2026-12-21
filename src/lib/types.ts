import type { Edge, Node } from '@xyflow/react'
import type { MediaKind, VideoTask } from './models'

export type DataKind = 'text' | MediaKind

export interface PromptData extends Record<string, unknown> {
  text: string
  label?: string
  collapsed?: boolean
}

export interface MediaData extends Record<string, unknown> {
  mode: 'file' | 'url'
  mediaId?: string
  url?: string
  name?: string
  size?: number
  mime?: string
  /** Duração em segundos (vídeo/áudio), lida quando a prévia carrega. Usada na estimativa de custo. */
  duration?: number
  label?: string
  collapsed?: boolean
}

export interface GenParams {
  duration: number
  resolution?: string
  aspectRatio?: string
  quality?: string
  seed?: number
  lockSeed: boolean
  generateAudio: boolean
  task: VideoTask
  /** Modelos de ampliação de vídeo */
  upscaleFactor?: number
  creativity?: number
  /** JSON livre enviado em provider.options (parâmetros extras do provedor). */
  extraJson?: string
}

export type RunStatus = 'idle' | 'running' | 'detached' | 'done' | 'error'

export interface GenRun {
  status: RunStatus
  jobId?: string
  detail?: string
  progress?: number
  error?: string
  startedAt?: number
  finishedAt?: number
  cost?: number
  /** true quando o job pode ter continuado na OpenRouter: dá para retomar sem pagar de novo */
  recoverable?: boolean
}

export interface GenResult {
  mediaId: string
  jobId: string
  /** modelo que gerou (o nó pode ter trocado depois) */
  modelId?: string
  signedUrl?: string
  expiresAt?: number
}

export interface GenData extends Record<string, unknown> {
  modelId: string
  prompt: string
  /** Texto de antes do Dirigir, para poder voltar: em qual nó estava e o que dizia. */
  undirected?: { node: string; text: string }
  params: GenParams
  run: GenRun
  result?: GenResult
  showAdvanced?: boolean
  /** false = configurações recolhidas (mostra só o resumo) */
  showConfig?: boolean
  label?: string
  collapsed?: boolean
}

export type PromptNode = Node<PromptData, 'prompt'>
export type ImageNode = Node<MediaData, 'image'>
export type VideoNode = Node<MediaData, 'video'>
export type AudioNode = Node<MediaData, 'audio'>
export type GenNode = Node<GenData, 'generate'>
export type AppNode = PromptNode | ImageNode | VideoNode | AudioNode | GenNode
export type AppEdge = Edge

export interface HistoryItem {
  id: string
  nodeId: string
  jobId: string
  mediaId: string
  modelId: string
  prompt: string
  params: GenParams
  cost?: number
  createdAt: number
  signedUrl?: string
  expiresAt?: number
}

/** Tipo de dado que sai de cada nó. */
export function outputKind(nodeType: string | undefined): DataKind | null {
  switch (nodeType) {
    case 'prompt':
      return 'text'
    case 'image':
      return 'image'
    case 'video':
    case 'generate':
      return 'video'
    case 'audio':
      return 'audio'
    default:
      return null
  }
}

/** Entradas do nó de geração. */
export const GEN_INPUTS: Record<string, { accepts: DataKind[]; multiple: boolean }> = {
  prompt: { accepts: ['text'], multiple: true },
  first_frame: { accepts: ['image'], multiple: false },
  last_frame: { accepts: ['image'], multiple: false },
  refs: { accepts: ['image', 'video', 'audio'], multiple: true },
  source: { accepts: ['video'], multiple: false },
}

export const KIND_COLOR: Record<DataKind, string> = {
  text: 'var(--k-text)',
  image: 'var(--k-image)',
  video: 'var(--k-video)',
  audio: 'var(--k-audio)',
}

export const KIND_LABEL: Record<DataKind, string> = {
  text: 'Texto',
  image: 'Imagem',
  video: 'Vídeo',
  audio: 'Áudio',
}
