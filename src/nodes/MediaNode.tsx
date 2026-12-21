import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Image as ImageIcon, Link2, Music, RefreshCw, Upload, Video, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { useMediaUrl } from '../lib/hooks'
import { formatBytes, kindOfMime, putMedia } from '../lib/media'
import { useStore } from '../lib/store'
import { KIND_COLOR, KIND_LABEL, type MediaData } from '../lib/types'
import type { Node } from '@xyflow/react'
import { NodeShell, StatusPill } from './NodeShell'

type K = 'image' | 'video' | 'audio'
const ICONS: Record<K, typeof ImageIcon> = { image: ImageIcon, video: Video, audio: Music }
const ACCEPT: Record<K, string> = { image: 'image/*', video: 'video/*', audio: 'audio/*' }
const HINT: Record<K, string> = {
  image: 'PNG, JPG ou WEBP — use como quadro ou referência',
  video: 'Use um link https: a OpenRouter recusa vídeo enviado do computador',
  audio: 'MP3/WAV — voz, música ou efeito para sincronizar',
}

export function MediaPreview({ kind, src, compact, onDuration }: { kind: K; src?: string; compact?: boolean; onDuration?: (seconds: number) => void }) {
  if (!src) return null
  if (kind === 'image') return <img className={`vm-preview ${compact ? 'compact' : ''}`} src={src} alt="" draggable={false} />
  // a duração entra na estimativa de custo (modelos que cobram pelo vídeo enviado, como Muse Video 2 e HappyWan)
  const loaded = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const d = e.currentTarget.duration
    if (onDuration && Number.isFinite(d) && d > 0) onDuration(Math.round(d * 10) / 10)
  }
  if (kind === 'video')
    return <video className={`vm-preview ${compact ? 'compact' : ''}`} src={src} controls={!compact} muted loop playsInline onLoadedMetadata={loaded} onMouseEnter={(e) => compact && e.currentTarget.play()} onMouseLeave={(e) => compact && e.currentTarget.pause()} />
  return <audio className="vm-audio nodrag" src={src} controls onLoadedMetadata={loaded} />
}

export function makeMediaNode(kind: K) {
  const Icon = ICONS[kind]
  return function MediaNode({ id, data, selected }: NodeProps<Node<MediaData>>) {
    const updateData = useStore((s) => s.updateData)
    const toast = useStore((s) => s.toast)
    const fileRef = useRef<HTMLInputElement>(null)
    const [over, setOver] = useState(false)
    const src = useMediaUrl(data.mode === 'file' ? data.mediaId : undefined, data.mode === 'url' ? data.url : undefined)

    async function ingest(f?: File) {
      if (!f) return
      if (kindOfMime(f.type) !== kind) {
        toast(`Esse arquivo não é ${KIND_LABEL[kind].toLowerCase()}.`, 'error')
        return
      }
      const mediaId = await putMedia(f, f.name)
      updateData(id, { mode: 'file', mediaId, name: f.name, size: f.size, mime: f.type, duration: undefined })
    }

    function onDrop(e: DragEvent) {
      e.preventDefault()
      e.stopPropagation()
      setOver(false)
      ingest(e.dataTransfer.files?.[0])
    }

    const hasContent = data.mode === 'file' ? !!data.mediaId : !!data.url
    const showSeg = data.mode === 'url' || !hasContent

    function clear() {
      updateData(id, { mediaId: undefined, name: undefined, size: undefined, mime: undefined, url: undefined, duration: undefined })
    }

    return (
      <NodeShell
        id={id}
        icon={<Icon size={14} />}
        title={KIND_LABEL[kind]}
        accent={KIND_COLOR[kind]}
        selected={selected}
        label={data.label}
        width={kind === 'audio' ? 290 : 260}
        collapsed={data.collapsed}
        status={!hasContent ? <StatusPill tone="warn">Vazio</StatusPill> : undefined}
      >
        {data.collapsed ? (
          <div className="media-mini">
            {hasContent && src && kind !== 'audio' ? (
              <span className="media-mini__thumb">
                {kind === 'image' ? (
                  <img src={src} alt="" draggable={false} />
                ) : (
                  <video
                    src={src}
                    muted
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const d = Math.round(e.currentTarget.duration * 10) / 10
                      if (Number.isFinite(d) && d > 0 && d !== data.duration) updateData(id, { duration: d })
                    }}
                  />
                )}
              </span>
            ) : (
              <span className="media-mini__thumb media-mini__thumb--empty">
                <Icon size={18} />
              </span>
            )}
            <span className="media-mini__text">
              <strong className="ellipsis">{data.name || data.url || 'Sem arquivo'}</strong>
              <small>{data.size ? formatBytes(data.size) : KIND_LABEL[kind]}</small>
            </span>
          </div>
        ) : (
          <>
            {showSeg && (
              <div className="seg nodrag" role="tablist" aria-label="Origem">
                <button role="tab" aria-selected={data.mode === 'file'} className={data.mode === 'file' ? 'on' : ''} onClick={() => updateData(id, { mode: 'file' })}>
                  <Upload size={12} /> Arquivo
                </button>
                <button role="tab" aria-selected={data.mode === 'url'} className={data.mode === 'url' ? 'on' : ''} onClick={() => updateData(id, { mode: 'url' })}>
                  <Link2 size={12} /> URL
                </button>
              </div>
            )}

            {data.mode === 'url' ? (
              <input className="vm-input nodrag" aria-label="Endereço do arquivo" placeholder="https://…" value={data.url ?? ''} onChange={(e) => updateData(id, { url: e.target.value, duration: undefined })} />
            ) : !hasContent ? (
              <button
                type="button"
                className={`dropzone nodrag ${over ? 'over' : ''}`}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setOver(true)
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
              >
                <Icon size={22} />
                <strong>Solte ou clique para enviar</strong>
                <span>{HINT[kind]}</span>
              </button>
            ) : null}

            {hasContent && src && (
              <div className="vm-preview-wrap nodrag" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
                <MediaPreview kind={kind} src={src} onDuration={(duration) => duration !== data.duration && updateData(id, { duration })} />
                {data.mode === 'file' && (
                  <div className="vm-preview__tools">
                    <button className="icon-btn" title="Trocar arquivo" aria-label="Trocar arquivo" onClick={() => fileRef.current?.click()}>
                      <RefreshCw size={13} />
                    </button>
                    <button className="icon-btn danger" title="Remover arquivo do nó" aria-label="Remover arquivo do nó" onClick={clear}>
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {data.mode === 'file' && hasContent && (
              <div className="vm-meta">
                <span className="ellipsis" title={data.name}>
                  {data.name}
                </span>
                <span>{data.size ? formatBytes(data.size) : ''}</span>
              </div>
            )}
          </>
        )}
        <input ref={fileRef} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => ingest(e.target.files?.[0])} />
        <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR[kind] }} title={`Saída de ${KIND_LABEL[kind].toLowerCase()}: ligue a um nó Gerar vídeo`} />
      </NodeShell>
    )
  }
}

export const ImageNode = makeMediaNode('image')
export const VideoNode = makeMediaNode('video')
export const AudioNode = makeMediaNode('audio')
