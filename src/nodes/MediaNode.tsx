import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Image as ImageIcon, Link2, Music, RefreshCw, Upload, Video } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { useMediaUrl } from '../lib/hooks'
import { formatBytes, kindOfMime, putMedia } from '../lib/media'
import { useStore } from '../lib/store'
import { KIND_COLOR, KIND_LABEL, type MediaData } from '../lib/types'
import type { Node } from '@xyflow/react'
import { NodeShell } from './NodeShell'

type K = 'image' | 'video' | 'audio'
const ICONS: Record<K, typeof ImageIcon> = { image: ImageIcon, video: Video, audio: Music }
const ACCEPT: Record<K, string> = { image: 'image/*', video: 'video/*', audio: 'audio/*' }
const HINT: Record<K, string> = {
  image: 'PNG, JPG ou WEBP — use como quadro ou referência',
  video: 'MP4/MOV curto — referência de movimento, estilo ou personagem',
  audio: 'MP3/WAV — voz, música ou efeito para sincronizar',
}

export function MediaPreview({ kind, src, compact }: { kind: K; src?: string; compact?: boolean }) {
  if (!src) return null
  if (kind === 'image') return <img className={`vm-preview ${compact ? 'compact' : ''}`} src={src} alt="" draggable={false} />
  if (kind === 'video')
    return <video className={`vm-preview ${compact ? 'compact' : ''}`} src={src} controls={!compact} muted loop playsInline onMouseEnter={(e) => compact && e.currentTarget.play()} onMouseLeave={(e) => compact && e.currentTarget.pause()} />
  return <audio className="vm-audio nodrag" src={src} controls />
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
      updateData(id, { mode: 'file', mediaId, name: f.name, size: f.size, mime: f.type })
    }

    function onDrop(e: DragEvent) {
      e.preventDefault()
      e.stopPropagation()
      setOver(false)
      ingest(e.dataTransfer.files?.[0])
    }

    const hasContent = data.mode === 'file' ? !!data.mediaId : !!data.url

    return (
      <NodeShell id={id} icon={<Icon size={14} />} title={KIND_LABEL[kind]} accent={KIND_COLOR[kind]} selected={selected} label={data.label} width={kind === 'audio' ? 290 : 260}>
        <div className="seg nodrag">
          <button className={data.mode === 'file' ? 'on' : ''} onClick={() => updateData(id, { mode: 'file' })}>
            <Upload size={12} /> Arquivo
          </button>
          <button className={data.mode === 'url' ? 'on' : ''} onClick={() => updateData(id, { mode: 'url' })}>
            <Link2 size={12} /> URL
          </button>
        </div>

        {data.mode === 'url' ? (
          <input
            className="vm-input nodrag"
            placeholder="https://…"
            value={data.url ?? ''}
            onChange={(e) => updateData(id, { url: e.target.value })}
          />
        ) : !hasContent ? (
          <div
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
          </div>
        ) : null}

        {hasContent && src && (
          <div className="vm-preview-wrap nodrag" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <MediaPreview kind={kind} src={src} />
          </div>
        )}

        {data.mode === 'file' && hasContent && (
          <div className="vm-meta">
            <span className="ellipsis" title={data.name}>{data.name}</span>
            <span>
              {data.size ? formatBytes(data.size) : ''}
              <button className="link-btn nodrag" onClick={() => fileRef.current?.click()}>
                <RefreshCw size={11} /> trocar
              </button>
            </span>
          </div>
        )}
        <input ref={fileRef} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => ingest(e.target.files?.[0])} />
        <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR[kind] }} />
      </NodeShell>
    )
  }
}

export const ImageNode = makeMediaNode('image')
export const VideoNode = makeMediaNode('video')
export const AudioNode = makeMediaNode('audio')
