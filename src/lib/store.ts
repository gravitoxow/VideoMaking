import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type XYPosition,
} from '@xyflow/react'
import { nanoid } from 'nanoid'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { BUILTIN_MODELS, DEFAULT_MODEL_ID, missingModel, nearestDuration, nearestResolution, withKnownFacts, type VideoModelSpec } from './models'
import { DEFAULT_BASE_URL } from './openrouter'
import { deleteMedia } from './media'
import type { SpendSummary } from './localApi'
import {
  GEN_INPUTS,
  KIND_COLOR,
  outputKind,
  type AppEdge,
  type AppNode,
  type GenData,
  type GenParams,
  type HistoryItem,
} from './types'

export interface ConfirmRequest {
  title: string
  lines: { label: string; detail: string; cost: string }[]
  total: string
  notes: string[]
  confirmLabel: string
  /** gasto de hoje e limite diário, para mostrar a barra do orçamento */
  budget?: { today: number; daily: number; total: number | null }
  resolve: (ok: boolean) => void
}

export interface DialogRequest {
  title: string
  message: string
  /** Texto longo para ler antes de decidir (com rolagem) */
  detail?: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  resolve: (ok: boolean) => void
}

export type SettingsTab = 'key' | 'credits' | 'claude' | 'models' | 'storage' | 'app'

interface Snapshot {
  nodes: AppNode[]
  edges: AppEdge[]
}

export interface Toast {
  id: string
  kind: 'info' | 'success' | 'error'
  text: string
}

interface State {
  nodes: AppNode[]
  edges: AppEdge[]
  apiKey: string
  baseUrl: string
  syncedModels: VideoModelSpec[]
  /** quando o catálogo foi buscado pela última vez */
  syncedAt: number
  /** modelos mais usados na OpenRouter, em ordem */
  ranking: { ids: string[]; at: number } | null
  /** todos os ids já vistos (para saber o que é lançamento) e os que chegaram e você ainda não viu */
  knownModels: string[]
  freshModels: string[]
  /** nó que está escolhendo o modelo */
  pickingFor: string | null
  setPickingFor: (id: string | null) => void
  history: HistoryItem[]
  galleryOpen: boolean
  galleryTab: 'studio' | 'canvas' | 'claude'
  shareKeyWithTools: boolean
  externalSeen: string[]
  externalUnseen: number
  setExternalUnseen: (n: number) => void
  settingsOpen: boolean
  settingsTab: SettingsTab
  openSettings: (tab?: SettingsTab) => void
  helpOpen: boolean
  setHelpOpen: (v: boolean) => void
  spend: SpendSummary | null
  setSpend: (s: SpendSummary | null) => void
  dialogReq: DialogRequest | null
  dialog: (r: Omit<DialogRequest, 'resolve'>) => Promise<boolean>
  past: Snapshot[]
  future: Snapshot[]
  undo: () => void
  redo: () => void
  /** guarda o estado atual como ponto de desfazer */
  mark: () => void
  toasts: Toast[]
  confirmReq: ConfirmRequest | null
  ask: (r: Omit<ConfirmRequest, 'resolve'>) => Promise<boolean>

  onNodesChange: (c: NodeChange<AppNode>[]) => void
  onEdgesChange: (c: EdgeChange<AppEdge>[]) => void
  onConnect: (c: Connection) => void
  isValidConnection: (c: Connection | AppEdge) => boolean
  addNode: (type: AppNode['type'], position: XYPosition, data?: Record<string, unknown>) => string
  updateData: <T extends Record<string, unknown>>(id: string, patch: Partial<T> | ((d: T) => Partial<T>)) => void
  removeNode: (id: string) => void
  /** Copia os nós com as ligações que entram neles. Devolve os ids novos. */
  duplicateNodes: (ids: string[]) => string[]
  /** Cola nós e ligações com ids novos, em volta de `at` (ou um pouco abaixo do original). */
  pasteGraph: (nodes: AppNode[], edges: AppEdge[], at?: XYPosition) => string[]
  moveNodes: (positions: Map<string, XYPosition>) => void
  setGraph: (nodes: AppNode[], edges: AppEdge[]) => void
  setApiKey: (k: string) => void
  setBaseUrl: (u: string) => void
  addHistory: (h: HistoryItem) => void
  removeHistory: (id: string) => void
  setGalleryOpen: (v: boolean) => void
  setGalleryTab: (t: 'studio' | 'canvas' | 'claude') => void
  setShareKeyWithTools: (v: boolean) => void
  markExternalSeen: (ids: string[]) => void
  setSettingsOpen: (v: boolean) => void
  toast: (text: string, kind?: Toast['kind']) => void
  dismissToast: (id: string) => void
}

const HISTORY_LIMIT = 60

function snap(nodes: AppNode[], edges: AppEdge[]): Snapshot {
  return { nodes: nodes.map((n) => ({ ...n, selected: false, dragging: false })), edges }
}

/** Um nó restaurado não pode voltar "gerando": sem processo acompanhando ele, ficaria preso. */
function calmRun(n: AppNode): AppNode {
  if (n.type !== 'generate') return n
  const d = n.data as GenData
  if (d.run.status !== 'running') return n
  return { ...n, data: { ...d, run: { ...d.run, status: d.run.jobId ? 'detached' : 'idle', detail: undefined, progress: undefined } } } as AppNode
}

/**
 * Desfazer/refazer só mexe na estrutura (quais nós existem, onde estão, como se ligam).
 * Textos, parâmetros e vídeos gerados dos nós que continuam existindo nunca são revertidos,
 * e um nó que está gerando agora nunca é removido (para não perder um vídeo já pago).
 */
function restore(target: Snapshot, current: AppNode[]): Snapshot {
  const byId = new Map(current.map((n) => [n.id, n]))
  const nodes = target.nodes.map((t) => {
    const c = byId.get(t.id)
    return c ? ({ ...t, data: c.data, selected: false } as AppNode) : calmRun({ ...t, selected: false } as AppNode)
  })
  const ids = new Set(nodes.map((n) => n.id))
  for (const c of current) {
    if (!ids.has(c.id) && c.type === 'generate' && (c.data as GenData).run.status === 'running') {
      nodes.push(c)
      ids.add(c.id)
    }
  }
  return { nodes, edges: target.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) }
}

export function defaultGenData(modelId = DEFAULT_MODEL_ID): GenData {
  const m = getModel(modelId)
  return {
    modelId,
    prompt: '',
    params: {
      duration: m.defaultDuration,
      resolution: m.defaultResolution ?? m.resolutions[0],
      aspectRatio: m.defaultAspectRatio ?? m.aspectRatios[0],
      lockSeed: false,
      generateAudio: m.audioOutput,
      task: m.tasks[0],
    },
    run: { status: 'idle' },
  }
}

function defaultData(type: AppNode['type']): Record<string, unknown> {
  switch (type) {
    case 'prompt':
      return { text: '' }
    case 'image':
    case 'video':
    case 'audio':
      return { mode: 'file' }
    case 'generate':
      return defaultGenData()
    default:
      return {}
  }
}

export function edgeStyle(kind: string | null) {
  const color = kind ? KIND_COLOR[kind as keyof typeof KIND_COLOR] : 'var(--line-3)'
  return { stroke: color, strokeWidth: 2 }
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      nodes: [],
      edges: [],
      apiKey: '',
      baseUrl: DEFAULT_BASE_URL,
      syncedModels: [],
      syncedAt: 0,
      ranking: null,
      knownModels: [],
      freshModels: [],
      pickingFor: null,
      setPickingFor: (pickingFor) => set({ pickingFor }),
      history: [],
      galleryOpen: false,
      galleryTab: 'canvas',
      shareKeyWithTools: !window.vmDesktop,
      externalSeen: [],
      externalUnseen: 0,
      setExternalUnseen: (externalUnseen) => set({ externalUnseen }),
      settingsOpen: false,
      settingsTab: 'key',
      openSettings: (tab) => set({ settingsOpen: true, settingsTab: tab ?? get().settingsTab }),
      helpOpen: false,
      setHelpOpen: (helpOpen) => set({ helpOpen }),
      spend: null,
      setSpend: (spend) => set({ spend }),
      dialogReq: null,
      dialog: (r) =>
        new Promise<boolean>((resolve) => {
          get().dialogReq?.resolve(false)
          set({
            dialogReq: {
              ...r,
              resolve: (ok) => {
                set({ dialogReq: null })
                resolve(ok)
              },
            },
          })
        }),
      past: [],
      future: [],
      undo: () => {
        const { past, future, nodes, edges } = get()
        const target = past[past.length - 1]
        if (!target) return
        const r = restore(target, nodes)
        set({ past: past.slice(0, -1), future: [...future, snap(nodes, edges)].slice(-HISTORY_LIMIT), nodes: r.nodes, edges: r.edges })
      },
      redo: () => {
        const { past, future, nodes, edges } = get()
        const target = future[future.length - 1]
        if (!target) return
        const r = restore(target, nodes)
        set({ future: future.slice(0, -1), past: [...past, snap(nodes, edges)].slice(-HISTORY_LIMIT), nodes: r.nodes, edges: r.edges })
      },
      toasts: [],
      confirmReq: null,
      ask: (r) =>
        new Promise<boolean>((resolve) => {
          // um pedido novo substitui o anterior: o anterior conta como "Cancelar" (antes ficava pendurado para sempre)
          get().confirmReq?.resolve(false)
          set({
            confirmReq: {
              ...r,
              resolve: (ok) => {
                set({ confirmReq: null })
                resolve(ok)
              },
            },
          })
        }),

      onNodesChange: (changes) => {
        const cur = get()
        // guarda um ponto de desfazer ao começar a arrastar e ao remover nós
        const startsDrag = changes.some((c) => c.type === 'position' && c.dragging && !cur.nodes.find((n) => n.id === c.id)?.dragging)
        const removes = changes.some((c) => c.type === 'remove')
        if (startsDrag || removes) set({ past: [...cur.past, snap(cur.nodes, cur.edges)].slice(-HISTORY_LIMIT), future: [] })
        set({ nodes: applyNodeChanges(changes, get().nodes) })
      },
      onEdgesChange: (changes) => {
        const cur = get()
        if (changes.some((c) => c.type === 'remove')) set({ past: [...cur.past, snap(cur.nodes, cur.edges)].slice(-HISTORY_LIMIT), future: [] })
        set({ edges: applyEdgeChanges(changes, get().edges) })
      },

      isValidConnection: (c) => {
        const { nodes } = get()
        if (c.source === c.target) return false
        const src = nodes.find((n) => n.id === c.source)
        const tgt = nodes.find((n) => n.id === c.target)
        if (!src || !tgt || tgt.type !== 'generate') return false
        const spec = GEN_INPUTS[c.targetHandle ?? '']
        const kind = outputKind(src.type)
        if (!spec || !kind || !spec.accepts.includes(kind)) return false
        if (createsCycle(get().edges, c.source, c.target)) return false
        return true
      },

      onConnect: (c) => {
        if (!get().isValidConnection(c)) return
        const spec = GEN_INPUTS[c.targetHandle ?? '']
        let edges = get().edges
        if (spec && !spec.multiple) {
          edges = edges.filter((e) => !(e.target === c.target && e.targetHandle === c.targetHandle))
        }
        const src = get().nodes.find((n) => n.id === c.source)
        const kind = outputKind(src?.type)
        get().mark()
        set({
          edges: addEdge({ ...c, id: `e-${nanoid(6)}`, animated: false, style: edgeStyle(kind), data: { kind } }, edges),
        })
      },

      addNode: (type, position, data) => {
        const id = `${type}-${nanoid(6)}`
        const node = { id, type, position, data: { ...defaultData(type), ...(data ?? {}) } } as AppNode
        get().mark()
        set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), { ...node, selected: true }] })
        return id
      },

      updateData: (id, patch) =>
        set({
          nodes: get().nodes.map((n) => {
            if (n.id !== id) return n
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const p = typeof patch === 'function' ? patch(n.data as any) : patch
            return { ...n, data: { ...n.data, ...p } } as AppNode
          }),
        }),

      removeNode: (id) => {
        get().mark()
        set({
          nodes: get().nodes.filter((n) => n.id !== id),
          edges: get().edges.filter((e) => e.source !== id && e.target !== id),
        })
      },

      duplicateNodes: (ids) => {
        const { nodes, edges, pasteGraph } = get()
        const set_ = new Set(ids)
        return pasteGraph(
          nodes.filter((n) => set_.has(n.id)),
          edges.filter((e) => set_.has(e.target)),
        )
      },

      pasteGraph: (source, links, at) => {
        if (!source.length) return []
        const ids = new Map(source.map((n) => [n.id, `${n.type}-${nanoid(6)}`]))
        const left = Math.min(...source.map((n) => n.position.x))
        const top = Math.min(...source.map((n) => n.position.y))
        const shift = at ? { x: at.x - left, y: at.y - top } : { x: 40, y: 40 }
        const copies = source.map((n) => {
          const data = structuredClone(n.data) as Record<string, unknown>
          if (n.type === 'generate') {
            data.run = { status: 'idle' }
            delete data.result
            delete data.undirected
          }
          return { id: ids.get(n.id)!, type: n.type, position: { x: n.position.x + shift.x, y: n.position.y + shift.y }, data, selected: true } as AppNode
        })
        const here = new Set(get().nodes.map((n) => n.id))
        const newEdges = links
          .filter((e) => ids.has(e.target) && (ids.has(e.source) || here.has(e.source)))
          .map((e) => ({ ...e, id: `e-${nanoid(6)}`, source: ids.get(e.source) ?? e.source, target: ids.get(e.target)!, selected: false }))
        get().mark()
        set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), ...copies], edges: [...get().edges, ...newEdges] })
        return copies.map((n) => n.id)
      },

      moveNodes: (positions) => {
        get().mark()
        set({ nodes: get().nodes.map((n) => (positions.has(n.id) ? { ...n, position: positions.get(n.id)! } : n)) })
      },

      setGraph: (nodes, edges) => {
        get().mark()
        set({ nodes, edges })
      },
      mark: () => {
        const cur = get()
        set({ past: [...cur.past, snap(cur.nodes, cur.edges)].slice(-HISTORY_LIMIT), future: [] })
      },
      setApiKey: (apiKey) => set({ apiKey: apiKey.trim() }),
      setBaseUrl: (baseUrl) => set({ baseUrl: baseUrl.trim() || DEFAULT_BASE_URL }),
      addHistory: (h) => set({ history: [h, ...get().history] }),
      removeHistory: (id) => {
        const item = get().history.find((h) => h.id === id)
        set({ history: get().history.filter((h) => h.id !== id) })
        // apaga o arquivo também, se nada mais usa (antes o vídeo ficava ocupando espaço para sempre)
        if (item && !referencedMedia().has(item.mediaId)) void deleteMedia(item.mediaId)
      },
      setGalleryOpen: (galleryOpen) => set({ galleryOpen }),
      setGalleryTab: (galleryTab) => set({ galleryTab }),
      setShareKeyWithTools: (shareKeyWithTools) => set({ shareKeyWithTools }),
      markExternalSeen: (ids) => set({ externalSeen: Array.from(new Set([...get().externalSeen, ...ids])).slice(-500) }),
      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
      toast: (text, kind = 'info') => {
        const id = nanoid(6)
        set({ toasts: [...get().toasts, { id, kind, text }] })
        setTimeout(() => get().dismissToast(id), kind === 'error' ? 8000 : 4000)
      },
      dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
    }),
    {
      name: 'videomaking-state',
      version: 1,
      partialize: (s) => ({
        nodes: s.nodes.map((n) => ({ ...n, selected: false, dragging: false })),
        edges: s.edges,
        // A chave fica só em memória. O desktop usa o cofre do Windows.
        baseUrl: s.baseUrl,
        syncedModels: s.syncedModels,
        syncedAt: s.syncedAt,
        ranking: s.ranking,
        knownModels: s.knownModels,
        freshModels: s.freshModels,
        history: s.history,
        shareKeyWithTools: s.shareKeyWithTools,
        externalSeen: s.externalSeen,
      }),
    },
  ),
)

/** Todos os arquivos ainda em uso: nós do canvas, galeria e passos do desfazer/refazer. */
export function referencedMedia(): Set<string> {
  const { nodes, history, past, future } = useStore.getState()
  const ids = new Set<string>()
  const fromNodes = (list: AppNode[]) => {
    for (const n of list) {
      const d = n.data as Record<string, unknown> & { mediaId?: string; result?: { mediaId?: string } }
      if (typeof d.mediaId === 'string') ids.add(d.mediaId)
      if (typeof d.result?.mediaId === 'string') ids.add(d.result.mediaId)
    }
  }
  fromNodes(nodes)
  for (const s of [...past, ...future]) fromNodes(s.nodes)
  for (const h of history) ids.add(h.mediaId)
  return ids
}

function createsCycle(edges: AppEdge[], source: string, target: string) {
  // ligar source -> target cria ciclo se target já alcança source
  const stack = [target]
  const seen = new Set<string>()
  while (stack.length) {
    const cur = stack.pop()!
    if (cur === source) return true
    if (seen.has(cur)) continue
    seen.add(cur)
    for (const e of edges) if (e.source === cur) stack.push(e.target)
  }
  return false
}

/** Todos os modelos do catálogo da OpenRouter (sem internet, os embutidos). */
export function allModels(): VideoModelSpec[] {
  const synced = useStore.getState().syncedModels
  return synced.length ? synced.map(withKnownFacts) : BUILTIN_MODELS
}

/** Ficha do modelo. Um id fora do catálogo volta marcado como `missing`: nunca é trocado por outro modelo em silêncio. */
export function getModel(id: string): VideoModelSpec {
  const synced = useStore?.getState?.().syncedModels ?? []
  const s = synced.find((m) => m.id === id)
  if (s) return withKnownFacts(s)
  return (synced.length ? undefined : BUILTIN_MODELS.find((m) => m.id === id)) ?? missingModel(id)
}

/** Ajusta os parâmetros ao que o modelo aceita, mudando só o que não serve. */
export function fitParams(m: VideoModelSpec, p: GenParams): GenParams {
  if (m.missing) return p
  return {
    ...p,
    duration: m.lengthFrom ? p.duration : nearestDuration(m, p.duration),
    resolution: nearestResolution(m, p.resolution),
    aspectRatio: m.aspectRatios.includes(p.aspectRatio ?? '') ? p.aspectRatio : (m.defaultAspectRatio ?? m.aspectRatios[0]),
    quality: m.qualities?.includes(p.quality ?? '') ? p.quality : undefined,
    task: m.tasks.includes(p.task) ? p.task : m.tasks[0],
    generateAudio: m.audioAlways ? true : m.audioOutput ? p.generateAudio : false,
    upscaleFactor: m.upscale ? Math.min(m.upscale.max, Math.max(m.upscale.min, p.upscaleFactor ?? 2)) : undefined,
    creativity: m.creativity?.length ? (m.creativity.includes(p.creativity ?? NaN) ? p.creativity : m.creativity[0]) : undefined,
  }
}

/** Depois de atualizar o catálogo: os nós parados acompanham as mudanças de limite do modelo deles. */
export function fitToCatalog() {
  const { nodes } = useStore.getState()
  let changed = false
  const next = nodes.map((n) => {
    if (n.type !== 'generate' || (n.data as GenData).run.status === 'running') return n
    const d = n.data as GenData
    const params = fitParams(getModel(d.modelId), d.params)
    if ((Object.keys(params) as (keyof GenParams)[]).every((k) => params[k] === d.params[k])) return n
    changed = true
    return { ...n, data: { ...d, params } } as AppNode
  })
  if (changed) useStore.setState({ nodes: next })
}
