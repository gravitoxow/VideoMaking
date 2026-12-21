import { Clapperboard, Image as ImageIcon, Music, Type, Video } from 'lucide-react'
import type { DragEvent } from 'react'
import { KIND_COLOR } from '../lib/types'
import type { AppNode } from '../lib/types'

export const PALETTE: { type: AppNode['type']; label: string; desc: string; icon: typeof Type; color: string }[] = [
  { type: 'prompt', label: 'Texto', desc: 'Prompt ou roteiro', icon: Type, color: KIND_COLOR.text },
  { type: 'image', label: 'Imagem', desc: 'Quadro ou referência', icon: ImageIcon, color: KIND_COLOR.image },
  { type: 'video', label: 'Vídeo', desc: 'Referência de movimento', icon: Video, color: KIND_COLOR.video },
  { type: 'audio', label: 'Áudio', desc: 'Voz, música, efeito', icon: Music, color: KIND_COLOR.audio },
  { type: 'generate', label: 'Gerar vídeo', desc: 'Modelo de IA', icon: Clapperboard, color: 'var(--k-generate)' },
]

/** Barra de ferramentas compacta: clique para adicionar um nó ou arraste para o canvas. */
export function Dock({ onAdd }: { onAdd: (type: AppNode['type']) => void }) {
  function onDragStart(e: DragEvent, type: string) {
    e.dataTransfer.setData('application/vm-node', type)
    e.dataTransfer.effectAllowed = 'move'
  }
  return (
    <nav className="dock" aria-label="Adicionar nós">
      {PALETTE.map((p, i) => (
        <div key={p.type} className="dock__slot">
          {i === PALETTE.length - 1 && <span className="dock__sep" />}
          <button
            className="dock__btn"
            draggable
            onDragStart={(e) => onDragStart(e, p.type)}
            onClick={() => onAdd(p.type)}
            aria-label={`Adicionar nó ${p.label}`}
            data-tip={`${p.label} · ${p.desc}`}
            data-tip-pos="right"
            style={{ ['--c' as string]: p.color }}
          >
            <p.icon size={18} />
            <span>{p.type === 'generate' ? 'Gerar' : p.label}</span>
          </button>
        </div>
      ))}
    </nav>
  )
}
