import type { XYPosition } from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { useOutsideClick } from '../lib/hooks'
import { getModel } from '../lib/store'
import { takesSource, type MediaKind } from '../lib/models'
import type { AppNode, DataKind, GenData } from '../lib/types'
import { PALETTE } from './Dock'

export interface AddChoice {
  type: AppNode['type']
  label: string
  /** entrada do nó Gerar vídeo em que a ligação termina */
  handle?: string
}
export interface AddRequest {
  /** ponto na tela, dentro da área do canvas */
  at: XYPosition
  /** o mesmo ponto no fluxo */
  flow: XYPosition
  /** ligação solta no vazio: de que nó ela saiu e por qual lado */
  from?: { node: AppNode; handle: string; side: 'source' | 'target' }
}

const label = (type: AppNode['type']) => PALETTE.find((p) => p.type === type)!.label
const ADD: Record<MediaKind | 'text', AppNode['type']> = { text: 'prompt', image: 'image', video: 'video', audio: 'audio' }

/** O que faz sentido criar a partir de uma ligação solta (ou tudo, com clique no fundo). */
export function choicesFor(from: AddRequest['from'], kind: DataKind | null): AddChoice[] {
  if (!from) return PALETTE.map((p) => ({ type: p.type, label: p.label }))
  if (from.side === 'source') {
    const to = (handle: string, text: string): AddChoice => ({ type: 'generate', label: text, handle })
    if (kind === 'text') return [to('prompt', 'Gerar vídeo com este texto')]
    if (kind === 'image') return [to('first_frame', 'Gerar vídeo a partir desta imagem'), to('refs', 'Gerar vídeo com ela de referência')]
    if (kind === 'video') return [to('source', 'Editar ou estender este vídeo'), to('refs', 'Gerar vídeo com ele de referência')]
    return kind === 'audio' ? [to('refs', 'Gerar vídeo com este áudio')] : []
  }
  if (from.node.type !== 'generate') return []
  const model = getModel((from.node.data as GenData).modelId)
  const add = (k: MediaKind | 'text'): AddChoice => ({ type: ADD[k], label: label(ADD[k]), handle: from.handle })
  if (from.handle === 'prompt') return [add('text')]
  if (from.handle === 'refs') return (['image', 'video', 'audio'] as const).filter((k) => model.references[k]).map(add)
  if (from.handle === 'source') return takesSource(model) ? [{ type: 'generate', label: label('generate'), handle: 'source' }, add('video')] : []
  return [add('image')]
}

export function AddMenu({ request, choices, onPick, onClose }: { request: AddRequest; choices: AddChoice[]; onPick: (c: AddChoice) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useOutsideClick(ref, onClose)
  useEffect(() => {
    const box = ref.current
    const area = box?.parentElement
    if (!box || !area) return
    // não deixa o menu sair da área visível
    box.style.left = `${Math.max(8, Math.min(request.at.x, area.clientWidth - box.offsetWidth - 8))}px`
    box.style.top = `${Math.max(8, Math.min(request.at.y, area.clientHeight - box.offsetHeight - 8))}px`
    box.querySelector('button')?.focus({ preventScroll: true })
  }, [request])

  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') return onClose()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...ref.current!.querySelectorAll('button')]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
  }

  return (
    <div className="add-menu" ref={ref} role="menu" aria-label="Adicionar nó" onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      <span>{request.from ? 'Ligar a um nó novo' : 'Adicionar'}</span>
      {choices.map((c) => {
        const item = PALETTE.find((p) => p.type === c.type)!
        return (
          <button key={c.type + c.label} role="menuitem" onClick={() => onPick(c)} style={{ ['--c' as string]: item.color }}>
            <item.icon size={15} />
            {c.label}
          </button>
        )
      })}
    </div>
  )
}
