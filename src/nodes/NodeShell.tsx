import { Copy, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore } from '../lib/store'

interface Props {
  id: string
  icon: ReactNode
  title: string
  accent: string
  selected?: boolean
  label?: string
  width?: number
  headerExtra?: ReactNode
  children: ReactNode
  className?: string
}

export function NodeShell({ id, icon, title, accent, selected, label, width = 280, headerExtra, children, className }: Props) {
  const updateData = useStore((s) => s.updateData)
  const removeNode = useStore((s) => s.removeNode)
  const duplicateNode = useStore((s) => s.duplicateNode)
  return (
    <div
      className={`vm-node ${selected ? 'is-selected' : ''} ${className ?? ''}`}
      style={{ width, ['--accent' as string]: accent }}
    >
      <div className="vm-node__header">
        <span className="vm-node__icon">{icon}</span>
        <input
          className="vm-node__title nodrag"
          value={label ?? ''}
          placeholder={title}
          onChange={(e) => updateData(id, { label: e.target.value })}
          spellCheck={false}
        />
        {headerExtra}
        <div className="vm-node__actions">
          <button className="icon-btn nodrag" title="Duplicar" onClick={() => duplicateNode(id)}>
            <Copy size={13} />
          </button>
          <button className="icon-btn nodrag danger" title="Excluir" onClick={() => removeNode(id)}>
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <div className="vm-node__body">{children}</div>
    </div>
  )
}
