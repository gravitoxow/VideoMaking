import { Clapperboard, Image as ImageIcon, Music, Type, Video } from 'lucide-react'
import type { DragEvent } from 'react'
import { KIND_COLOR } from '../lib/types'
import type { AppNode } from '../lib/types'

export const PALETTE: { type: AppNode['type']; label: string; desc: string; icon: typeof Type; color: string }[] = [
  { type: 'prompt', label: 'Texto', desc: 'Prompt / roteiro', icon: Type, color: KIND_COLOR.text },
  { type: 'image', label: 'Imagem', desc: 'Quadro ou referência', icon: ImageIcon, color: KIND_COLOR.image },
  { type: 'video', label: 'Vídeo', desc: 'Referência de movimento', icon: Video, color: KIND_COLOR.video },
  { type: 'audio', label: 'Áudio', desc: 'Voz, música, efeito', icon: Music, color: KIND_COLOR.audio },
  { type: 'generate', label: 'Gerar vídeo', desc: 'Modelo de IA', icon: Clapperboard, color: '#f59e0b' },
]

export function Palette({ onAdd }: { onAdd: (type: AppNode['type']) => void }) {
  function onDragStart(e: DragEvent, type: string) {
    e.dataTransfer.setData('application/vm-node', type)
    e.dataTransfer.effectAllowed = 'move'
  }
  return (
    <aside className="palette">
      <div className="palette__title">Nós</div>
      {PALETTE.map((p) => (
        <button key={p.type} className="palette__item" draggable onDragStart={(e) => onDragStart(e, p.type)} onClick={() => onAdd(p.type)} title={`${p.label} — arraste para o canvas ou clique`}>
          <span className="palette__icon" style={{ color: p.color, background: `${p.color}1f`, borderColor: `${p.color}55` }}>
            <p.icon size={16} />
          </span>
          <span className="palette__text">
            <strong>{p.label}</strong>
            <small>{p.desc}</small>
          </span>
        </button>
      ))}
      <div className="palette__legend">
        {(['text', 'image', 'video', 'audio'] as const).map((k) => (
          <span key={k}>
            <i style={{ background: KIND_COLOR[k] }} />
            {{ text: 'texto', image: 'imagem', video: 'vídeo', audio: 'áudio' }[k]}
          </span>
        ))}
      </div>
    </aside>
  )
}
