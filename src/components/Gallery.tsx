import { Copy, Download, Film, PlusSquare, Trash2, X } from 'lucide-react'
import { formatUsd, useMediaUrl } from '../lib/hooks'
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
          <a className="icon-btn" href={url} download={`${h.jobId}.mp4`} title="Baixar">
            <Download size={14} />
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

export function Gallery({ onAddToCanvas }: { onAddToCanvas: (h: HistoryItem) => void }) {
  const open = useStore((s) => s.galleryOpen)
  const setOpen = useStore((s) => s.setGalleryOpen)
  const history = useStore((s) => s.history)
  const total = history.reduce((a, h) => a + (h.cost ?? 0), 0)
  return (
    <aside className={`gallery ${open ? 'open' : ''}`}>
      <header>
        <h3>
          <Film size={16} /> Galeria <span className="muted">({history.length})</span>
        </h3>
        <button className="icon-btn" onClick={() => setOpen(false)}>
          <X size={16} />
        </button>
      </header>
      {history.length > 0 && <p className="hint">Gasto total: {formatUsd(total)}</p>}
      <div className="gallery__list">
        {history.length === 0 && <p className="hint center">Seus vídeos gerados aparecem aqui.</p>}
        {history.map((h) => (
          <Item key={h.id} h={h} onAddToCanvas={onAddToCanvas} />
        ))}
      </div>
    </aside>
  )
}
