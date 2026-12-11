import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Download, Film, KeyRound, LayoutTemplate, Play, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Gallery } from './components/Gallery'
import { Palette } from './components/Palette'
import { SettingsModal } from './components/SettingsModal'
import { ConfirmModal } from './components/ConfirmModal'
import { Toasts } from './components/Toasts'
import { fileUrl, type ExternalVideo } from './lib/localApi'
import { kindOfMime, putMedia } from './lib/media'
import { requestRun, resumeAll, runAll } from './lib/runner'
import { defaultGenData, getModel, useStore } from './lib/store'
import { TEMPLATES, type Template } from './lib/templates'
import { KIND_COLOR, outputKind, type AppNode, type HistoryItem } from './lib/types'
import { GenerateNode } from './nodes/GenerateNode'
import { AudioNode, ImageNode, VideoNode } from './nodes/MediaNode'
import { PromptNode } from './nodes/PromptNode'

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
  const apiKey = useStore((s) => s.apiKey)
  const history = useStore((s) => s.history)
  const externalUnseen = useStore((s) => s.externalUnseen)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const galleryOpen = useStore((s) => s.galleryOpen)
  const setGalleryOpen = useStore((s) => s.setGalleryOpen)
  const toast = useStore((s) => s.toast)
  const rf = useReactFlow()
  const wrapper = useRef<HTMLDivElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [fileOver, setFileOver] = useState(false)

  useEffect(() => {
    resumeAll()
  }, [])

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
      setTemplatesOpen(false)
      setTimeout(() => rf.fitView({ nodes: g.nodes.map((n) => ({ id: n.id })), padding: 0.25, duration: 500 }), 50)
    },
    [nodes.length, center, setGraph, rf],
  )

  // atalhos: Ctrl/Cmd+Enter roda o nó de geração selecionado (ou todos)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        // tecla segurada ou confirmação já aberta: ignora (evita pedidos repetidos)
        if (e.repeat || useStore.getState().confirmReq) return
        const sel = useStore.getState().nodes.filter((n) => n.selected && n.type === 'generate')
        if (sel.length) requestRun(sel.map((n) => n.id))
        else runAll()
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

  function addFromHistory(h: HistoryItem) {
    addNode('video', center(), { mode: 'file', mediaId: h.mediaId, name: `${h.jobId}.mp4`, label: 'Vídeo gerado' })
    toast('Vídeo adicionado ao canvas.', 'success')
  }

  async function openExternal(v: ExternalVideo, asGenerate: boolean) {
    try {
      const blob = await (await fetch(fileUrl(v))).blob()
      const mediaId = await putMedia(blob, v.file)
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
      setGraph(j.nodes, j.edges)
      setTimeout(() => rf.fitView({ padding: 0.2, duration: 400 }), 50)
      toast('Fluxo importado. Arquivos enviados não vêm junto — reenvie se necessário.', 'info')
    } catch (e) {
      toast(`Não foi possível importar: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const genCount = nodes.filter((n) => n.type === 'generate').length

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          <span>
            Video<b>Making</b>
          </span>
        </div>
        <div className="topbar__center">
          <div className="menu">
            <button className="btn btn--ghost" onClick={() => setTemplatesOpen(!templatesOpen)}>
              <LayoutTemplate size={15} /> Modelos de fluxo
            </button>
            {templatesOpen && (
              <div className="menu__pop" onMouseLeave={() => setTemplatesOpen(false)}>
                {TEMPLATES.map((t) => (
                  <button key={t.id} onClick={() => insertTemplate(t)}>
                    <span className="emoji">{t.emoji}</span>
                    <span>
                      <strong>{t.title}</strong>
                      <small>{t.description}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="btn btn--ghost" onClick={exportFlow} title="Exportar fluxo (JSON)">
            <Download size={15} />
          </button>
          <button className="btn btn--ghost" onClick={() => importRef.current?.click()} title="Importar fluxo (JSON)">
            <Upload size={15} />
          </button>
          <button
            className="btn btn--ghost"
            title="Limpar canvas"
            disabled={!nodes.length}
            onClick={() => {
              if (confirm('Limpar o canvas? Os vídeos da galeria continuam salvos.')) setGraph([], [])
            }}
          >
            <Trash2 size={15} />
          </button>
          <input ref={importRef} type="file" accept="application/json" hidden onChange={(e) => importFlow(e.target.files?.[0])} />
        </div>
        <div className="topbar__right">
          <button className="btn btn--primary" disabled={!genCount} onClick={() => runAll()} title="Gera só os nós que ainda não têm vídeo (Ctrl+Enter)">
            <Play size={15} /> Gerar pendentes
          </button>
          <button className={`btn btn--ghost ${galleryOpen ? 'active' : ''}`} onClick={() => setGalleryOpen(!galleryOpen)}>
            <Film size={15} /> Galeria {externalUnseen > 0 ? <span className="badge">+{externalUnseen}</span> : history.length > 0 && <span className="badge">{history.length}</span>}
          </button>
          <button className={`btn btn--ghost key-btn ${apiKey ? 'ok' : 'missing'}`} onClick={() => setSettingsOpen(true)}>
            <KeyRound size={15} /> {apiKey ? 'OpenRouter' : 'Adicionar chave'}
            <i className="dot" />
          </button>
        </div>
      </header>

      <div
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
          connectionLineStyle={{ stroke: '#a5b4fc', strokeWidth: 2, strokeDasharray: '6 4' }}
          defaultEdgeOptions={{ type: 'default' }}
          colorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
          minZoom={0.15}
          maxZoom={2}
          deleteKeyCode={['Backspace', 'Delete']}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#2a2f45" />
          <Controls position="bottom-left" showInteractive={false} />
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={(n) => (n.type === 'generate' ? '#f59e0b' : KIND_COLOR[outputKind(n.type) ?? 'text'])}
            maskColor="rgba(8,10,20,.7)"
          />
          <Panel position="top-left">
            <Palette onAdd={(t) => addNode(t, center())} />
          </Panel>
        </ReactFlow>

        {nodes.length === 0 && (
          <div className="empty">
            <h1>
              Crie vídeos com <span className="grad">nós</span>
            </h1>
            <p>Conecte textos, imagens, vídeos e áudios a um nó de geração. Escolha um ponto de partida:</p>
            <div className="empty__grid">
              {TEMPLATES.map((t) => (
                <button key={t.id} className="empty__card" onClick={() => insertTemplate(t)}>
                  <span className="emoji">{t.emoji}</span>
                  <strong>{t.title}</strong>
                  <small>{t.description}</small>
                </button>
              ))}
            </div>
            {!apiKey && (
              <button className="btn btn--primary" onClick={() => setSettingsOpen(true)}>
                <KeyRound size={15} /> Primeiro, adicione sua chave da OpenRouter
              </button>
            )}
            <p className="hint">Dica: arraste arquivos do seu computador direto para o canvas.</p>
          </div>
        )}
        {fileOver && <div className="drop-overlay">Solte para criar nós de mídia</div>}
      </div>

      <Gallery onAddToCanvas={addFromHistory} onOpenExternal={openExternal} />
      <SettingsModal />
      <ConfirmModal />
      <Toasts />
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
