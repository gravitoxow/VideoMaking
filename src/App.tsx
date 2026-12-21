import { UpdateCenter } from './desktop/UpdateCenter'
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ControlButton,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Redo2, Undo2 } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Gallery } from './components/Gallery'
import { useStudio } from './studio/api'
import { useTheme } from './lib/theme'
import { Dialog } from './components/Dialog'
import { EmptyState } from './components/EmptyState'
import { Dock } from './components/Dock'
import { HelpModal } from './components/HelpModal'
import { TopBar } from './components/TopBar'
import { SettingsModal } from './components/SettingsModal'
import { ConfirmModal } from './components/ConfirmModal'
import { Toasts } from './components/Toasts'
import { fileUrl, getSpend, type ExternalVideo } from './lib/localApi'
import { kindOfMime, putMedia, requestPersistentStorage } from './lib/media'
import { requestRun, resumeAll, runAll } from './lib/runner'
import { defaultGenData, getModel, useStore } from './lib/store'
import type { Template } from './lib/templates'
import { KIND_COLOR, outputKind, type AppNode, type HistoryItem } from './lib/types'
import { GenerateNode } from './nodes/GenerateNode'
import { AudioNode, ImageNode, VideoNode } from './nodes/MediaNode'
import { PromptNode } from './nodes/PromptNode'

// O Estúdio só é baixado quando você abre a aba (o app abre mais rápido).
const StudioView = lazy(() => import('./studio/StudioView').then((m) => ({ default: m.StudioView })))

const nodeTypes: NodeTypes = {
  prompt: PromptNode,
  image: ImageNode,
  video: VideoNode,
  audio: AudioNode,
  generate: GenerateNode,
}

function Canvas() {
  const nodes = useStore((s) => s.nodes)
  const edges = useStore((s) => s.edges)
  const onNodesChange = useStore((s) => s.onNodesChange)
  const onEdgesChange = useStore((s) => s.onEdgesChange)
  const onConnect = useStore((s) => s.onConnect)
  const isValidConnection = useStore((s) => s.isValidConnection)
  const addNode = useStore((s) => s.addNode)
  const setGraph = useStore((s) => s.setGraph)
  const history = useStore((s) => s.history)
  const toast = useStore((s) => s.toast)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const rf = useReactFlow()
  const view = useStudio((s) => s.view)
  const wrapper = useRef<HTMLDivElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const [fileOver, setFileOver] = useState(false)
  const theme = useTheme((s) => s.theme)

  useEffect(() => {
    resumeAll()
    // pede ao navegador para não apagar sozinho os vídeos guardados no app quando o disco enche
    void requestPersistentStorage()
  }, [])

  // gasto do dia: busca ao abrir, a cada 20 s e quando um vídeo termina ou a confirmação fecha
  const confirmOpen = useStore((s) => !!s.confirmReq)
  const setSpend = useStore((s) => s.setSpend)
  useEffect(() => {
    let alive = true
    const load = () => getSpend().then((r) => alive && setSpend(r))
    load()
    const t = setInterval(load, 20000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [history.length, confirmOpen, setSpend])

  const center = useCallback(() => {
    const r = wrapper.current?.getBoundingClientRect()
    const p = rf.screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 })
    return { x: p.x - 150 + Math.random() * 40, y: p.y - 120 + Math.random() * 40 }
  }, [rf])

  const insertTemplate = useCallback(
    (t: Template) => {
      const origin = nodes.length ? center() : { x: 0, y: 0 }
      const g = t.build(origin)
      const s = useStore.getState()
      setGraph([...s.nodes.map((n) => ({ ...n, selected: false })), ...g.nodes], [...s.edges, ...g.edges])
      setTimeout(
        () =>
          rf.fitView({
            nodes: g.nodes.map((n) => ({ id: n.id })),
            padding: 0.18,
            maxZoom: 1,
            duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320,
          }),
        50,
      )
    },
    [nodes.length, center, setGraph, rf],
  )

  // atalhos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      const mod = e.ctrlKey || e.metaKey
      const st = useStore.getState()
      if (document.querySelector('.modal-backdrop, [role="alertdialog"]') || st.galleryOpen) return
      if (useStudio.getState().view !== 'canvas') {
        if (!typing && e.key === '?') st.setHelpOpen(true)
        return
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault()
        // tecla segurada ou confirmação já aberta: ignora (evita pedidos repetidos)
        if (e.repeat || st.confirmReq) return
        const sel = st.nodes.filter((n) => n.selected && n.type === 'generate')
        if (sel.length) requestRun(sel.map((n) => n.id))
        else runAll()
        return
      }
      if (typing) return
      const k = e.key.toLowerCase()
      if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) st.redo()
        else st.undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        st.redo()
      } else if (mod && k === 'd') {
        e.preventDefault()
        st.nodes.filter((n) => n.selected).forEach((n) => st.duplicateNode(n.id))
      } else if (!mod && e.key === '?') {
        st.setHelpOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function onDrop(e: DragEvent) {
    e.preventDefault()
    setFileOver(false)
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const type = e.dataTransfer.getData('application/vm-node') as AppNode['type']
    if (type) {
      addNode(type, { x: pos.x - 140, y: pos.y - 40 })
      return
    }
    const files = Array.from(e.dataTransfer.files ?? [])
    let i = 0
    for (const f of files) {
      const kind = kindOfMime(f.type)
      if (!kind) {
        toast(`Tipo não suportado: ${f.name}`, 'error')
        continue
      }
      const mediaId = await putMedia(f, f.name)
      addNode(kind, { x: pos.x + i * 30, y: pos.y + i * 30 }, { mode: 'file', mediaId, name: f.name, size: f.size, mime: f.type })
      i++
    }
  }

  async function revealCanvas() {
    useStore.getState().setGalleryOpen(false)
    if (useStudio.getState().view === 'canvas') return
    useStudio.getState().setView('canvas')
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }

  async function addFromHistory(h: HistoryItem) {
    await revealCanvas()
    addNode('video', center(), { mode: 'file', mediaId: h.mediaId, name: `${h.jobId}.mp4`, label: 'Vídeo gerado' })
    toast('Vídeo adicionado ao canvas.', 'success')
  }

  async function openExternal(v: ExternalVideo, asGenerate: boolean) {
    try {
      const blob = await (await fetch(fileUrl(v))).blob()
      const mediaId = await putMedia(blob, v.file)
      await revealCanvas()
      if (!asGenerate) {
        addNode('video', center(), { mode: 'file', mediaId, name: v.file, size: blob.size, label: v.title ?? 'Vídeo do Claude' })
      } else {
        const g = defaultGenData(v.model && getModel(v.model).id === v.model ? v.model : undefined)
        g.prompt = v.prompt ?? ''
        g.label = v.title ?? 'Vídeo do Claude'
        g.params = {
          ...g.params,
          duration: v.duration ?? g.params.duration,
          resolution: v.resolution ?? g.params.resolution,
          aspectRatio: v.aspect_ratio ?? g.params.aspectRatio,
          generateAudio: v.audio ?? g.params.generateAudio,
          seed: v.seed ?? undefined,
        }
        g.result = { mediaId, jobId: v.job_id, signedUrl: v.signed_url ?? undefined, expiresAt: v.expires_at ?? undefined }
        g.run = { status: 'done', cost: v.cost ?? undefined }
        addNode('generate', center(), g)
      }
      toast('Adicionado ao canvas.', 'success')
    } catch (e) {
      toast(`Não foi possível abrir: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  function exportFlow() {
    const { nodes, edges } = useStore.getState()
    const blob = new Blob([JSON.stringify({ version: 1, nodes, edges }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `fluxo-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function importFlow(f?: File) {
    if (!f) return
    try {
      const j = JSON.parse(await f.text())
      if (!Array.isArray(j.nodes) || !Array.isArray(j.edges)) throw new Error('formato inválido')
      if (
        nodes.length &&
        !(await useStore
          .getState()
          .dialog({
            title: 'Substituir o fluxo aberto?',
            message: 'O arquivo vai ocupar o Canvas. Você pode desfazer a importação com Ctrl+Z.',
            confirmLabel: 'Importar fluxo',
          }))
      )
        return
      setGraph(j.nodes, j.edges)
      setTimeout(() => rf.fitView({ padding: 0.2, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320 }), 50)
      toast('Fluxo importado. Arquivos enviados não vêm junto — reenvie se necessário.', 'info')
    } catch (e) {
      toast(`Não foi possível importar: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  return (
    <div className="app">
      <TopBar
        onTemplate={insertTemplate}
        onExport={exportFlow}
        onImport={() => importRef.current?.click()}
        onClear={async () => {
          const ok = await useStore.getState().dialog({
            title: 'Limpar o canvas?',
            message: 'Todos os nós e ligações saem da tela. Os vídeos da galeria continuam salvos, e dá para desfazer com Ctrl+Z.',
            confirmLabel: 'Limpar canvas',
            danger: true,
          })
          if (ok) setGraph([], [])
        }}
      />
      <input
        ref={importRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          void importFlow(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {view === 'studio' && (
        <Suspense fallback={<div className="studio-loading">Abrindo o Estúdio…</div>}>
          <StudioView />
        </Suspense>
      )}
      <div
        hidden={view === 'studio'}
        className={`canvas ${fileOver ? 'file-over' : ''}`}
        ref={wrapper}
        onDragOver={(e) => {
          e.preventDefault()
          if (e.dataTransfer.types.includes('Files')) setFileOver(true)
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setFileOver(false)
        }}
        onDrop={onDrop}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          isValidConnection={isValidConnection}
          connectionLineType={ConnectionLineType.Bezier}
          connectionLineStyle={{ stroke: 'var(--accent)', strokeWidth: 2, strokeDasharray: '6 4' }}
          defaultEdgeOptions={{ type: 'default' }}
          colorMode={theme}
          fitView
          fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
          minZoom={0.15}
          maxZoom={2}
          deleteKeyCode={view === 'canvas' ? ['Backspace', 'Delete'] : null}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--line-2)" />
          <Controls position="bottom-left" showInteractive={false} aria-label="Zoom e histórico">
            <ControlButton onClick={undo} disabled={!canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer">
              <Undo2 />
            </ControlButton>
            <ControlButton onClick={redo} disabled={!canRedo} title="Refazer (Ctrl+Y)" aria-label="Refazer">
              <Redo2 />
            </ControlButton>
          </Controls>
          {nodes.length > 0 && (
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              style={{ width: 150, height: 100 }}
              nodeColor={(n) => (n.type === 'generate' ? 'var(--k-generate)' : KIND_COLOR[outputKind(n.type) ?? 'text'])}
              maskColor="color-mix(in srgb, var(--bg) 72%, transparent)"
            />
          )}
          <Panel position="top-left">
            <Dock onAdd={(t) => addNode(t, center())} />
          </Panel>
        </ReactFlow>

        {nodes.length === 0 && <EmptyState onTemplate={insertTemplate} onImport={() => importRef.current?.click()} />}
        {fileOver && <div className="drop-overlay">Solte para criar nós de mídia</div>}
      </div>

      <Gallery onAddToCanvas={addFromHistory} onOpenExternal={openExternal} />
      <SettingsModal />
      <ConfirmModal />
      <Dialog />
      <HelpModal />
      <Toasts />
      <UpdateCenter />
    </div>
  )
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  )
}
