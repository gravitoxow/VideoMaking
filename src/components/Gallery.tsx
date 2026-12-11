import { Bot, Clapperboard, Copy, Download, Film, PlusSquare, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatUsd, useMediaUrl } from '../lib/hooks'
import { fetchExternal, fileUrl, type ExternalVideo } from '../lib/localApi'
import { getModel, useStore } from '../lib/store'
import type { HistoryItem } from '../lib/types'

function Item({ h, onAddToCanvas }: { h: HistoryItem; onAddToCanvas: (h: HistoryItem) => void }) {
  const url = useMediaUrl(h.mediaId)
  const remove = useStore((s) => s.removeHistory)
  const toast = useStore((s) => s.toast)
  const m = getModel(h.modelId)
  return (
    <div className="gallery__item">
      {url ? <video src={url} controls loop playsInline preload="metadata" /> : <div className="gallery__missing">vídeo indisponível</div>}
      <p className="gallery__prompt" title={h.prompt}>
        {h.prompt || <em>sem prompt</em>}
      </p>
      <div className="gallery__meta">
        <span>{m.name}</span>
        <span>
          {h.params.duration}s · {h.params.resolution}
        </span>
        <span>{formatUsd(h.cost)}</span>
        <span>{new Date(h.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
      </div>
      <div className="gallery__actions">
        {url && (
          <a className="dl-btn" href={url} download={`${h.jobId}.mp4`} title="Baixar o MP4">
            <Download size={13} /> Baixar
          </a>
        )}
        <button
          className="icon-btn"
          title="Copiar prompt"
          onClick={() => {
            navigator.clipboard.writeText(h.prompt)
            toast('Prompt copiado.', 'success')
          }}
        >
          <Copy size={14} />
        </button>
        <button className="icon-btn" title="Adicionar ao canvas como vídeo" onClick={() => onAddToCanvas(h)}>
          <PlusSquare size={14} />
        </button>
        <button className="icon-btn danger" title="Remover do histórico" onClick={() => remove(h.id)}>
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
}

function ExternalItem({ v, onOpen }: { v: ExternalVideo; onOpen: (v: ExternalVideo, asGenerate: boolean) => void }) {
  const toast = useStore((s) => s.toast)
  const url = fileUrl(v)
  return (
    <div className="gallery__item">
      <video src={url} controls loop playsInline preload="metadata" />
      {v.original_request && <p className="gallery__request">“{v.original_request}”</p>}
      <details className="gallery__details">
        <summary>Prompt usado</summary>
        <pre>{v.prompt}</pre>
      </details>
      <div className="gallery__meta">
        <span className="src-pill">{v.source === 'claude' ? 'Claude' : 'CLI'}</span>
        <span>{v.model?.split('/').pop()}</span>
        <span>
          {v.duration ?? '?'}s · {v.resolution ?? ''}
          {v.aspect_ratio ? ` · ${v.aspect_ratio}` : ''}
        </span>
        <span>{formatUsd(v.cost ?? undefined)}</span>
        <span>{new Date(v.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
      </div>
      <div className="gallery__actions">
        <a className="dl-btn" href={`${url}?download=1`} download={v.file} title="Baixar o MP4">
          <Download size={13} /> Baixar
        </a>
        <button
          className="icon-btn"
          title="Copiar prompt"
          onClick={() => {
            navigator.clipboard.writeText(v.prompt ?? '')
            toast('Prompt copiado.', 'success')
          }}
        >
          <Copy size={14} />
        </button>
        <button className="icon-btn" title="Abrir no canvas como geração (dá para estender/editar)" onClick={() => onOpen(v, true)}>
          <Clapperboard size={14} />
        </button>
        <button className="icon-btn" title="Adicionar ao canvas como vídeo de referência" onClick={() => onOpen(v, false)}>
          <PlusSquare size={14} />
        </button>
      </div>
    </div>
  )
}

export function Gallery({
  onAddToCanvas,
  onOpenExternal,
}: {
  onAddToCanvas: (h: HistoryItem) => void
  onOpenExternal: (v: ExternalVideo, asGenerate: boolean) => void
}) {
  const open = useStore((s) => s.galleryOpen)
  const setOpen = useStore((s) => s.setGalleryOpen)
  const tab = useStore((s) => s.galleryTab)
  const setTab = useStore((s) => s.setGalleryTab)
  const history = useStore((s) => s.history)
  const unseen = useStore((s) => s.externalUnseen)
  const [external, setExternal] = useState<ExternalVideo[] | null>(null)

  // busca vídeos da CLI/Claude: a cada 4s com a galeria aberta, a cada 10s fechada
  useEffect(() => {
    let alive = true
    const tick = async () => {
      const list = await fetchExternal()
      if (!alive || !list) return
      setExternal(list)
      const st = useStore.getState()
      const seen = new Set(st.externalSeen)
      const fresh = list.filter((v) => !seen.has(v.id))
      if (st.externalSeen.length === 0 && fresh.length && !st.galleryOpen) {
        // primeira vez: marca tudo como visto sem notificar
        st.markExternalSeen(list.map((v) => v.id))
        return
      }
      if (st.galleryOpen && st.galleryTab === 'claude') {
        if (fresh.length) st.markExternalSeen(fresh.map((v) => v.id))
        st.setExternalUnseen(0)
      } else {
        if (fresh.length > st.externalUnseen) st.toast(`🤖 Novo vídeo do Claude: ${fresh[0].title || fresh[0].original_request || fresh[0].file}`, 'success')
        st.setExternalUnseen(fresh.length)
      }
    }
    tick()
    const t = setInterval(tick, open ? 4000 : 10000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [open, tab])

  const total = history.reduce((a, h) => a + (h.cost ?? 0), 0) + (external ?? []).reduce((a, v) => a + (v.cost ?? 0), 0)

  return (
    <aside className={`gallery ${open ? 'open' : ''}`}>
      <header>
        <h3>
          <Film size={16} /> Galeria
        </h3>
        <button className="icon-btn" onClick={() => setOpen(false)}>
          <X size={16} />
        </button>
      </header>
      <div className="tabs">
        <button className={tab === 'canvas' ? 'on' : ''} onClick={() => setTab('canvas')}>
          <Film size={13} /> Canvas ({history.length})
        </button>
        <button className={tab === 'claude' ? 'on' : ''} onClick={() => setTab('claude')}>
          <Bot size={13} /> Claude / CLI ({external?.length ?? 0}){unseen > 0 && <span className="badge">{unseen}</span>}
        </button>
      </div>
      {total > 0 && <p className="hint">Gasto total: {formatUsd(total)}</p>}
      <div className="gallery__list">
        {tab === 'canvas' ? (
          <>
            {history.length === 0 && <p className="hint center">Seus vídeos gerados no canvas aparecem aqui.</p>}
            {history.map((h) => (
              <Item key={h.id} h={h} onAddToCanvas={onAddToCanvas} />
            ))}
          </>
        ) : (
          <>
            {external === null && <p className="hint center">API local indisponível. Rode o app com npm run dev.</p>}
            {external?.length === 0 && (
              <p className="hint center">
                Peça ao Claude um vídeo (depois de rodar <code>npm run conectar-claude</code>) ou use <code>npm run vm -- gerar "..."</code>.
              </p>
            )}
            {external?.map((v) => (
              <ExternalItem key={v.id} v={v} onOpen={onOpenExternal} />
            ))}
          </>
        )}
      </div>
    </aside>
  )
}
