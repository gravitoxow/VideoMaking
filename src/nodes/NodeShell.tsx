import { ChevronDown, ChevronRight, Copy, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore } from '../lib/store'

export type PillTone = 'idle' | 'ok' | 'run' | 'bad' | 'warn'

export function StatusPill({ tone, children, busy }: { tone: PillTone; children: ReactNode; busy?: boolean }) {
  return (
    <span className={`pill pill--${tone}`} role="status">
      <i className={busy ? 'pill__spin' : ''} />
      {children}
    </span>
  )
}

interface Props {
  id: string
  icon: ReactNode
  title: string
  accent: string
  selected?: boolean
  label?: string
  width?: number
  collapsed?: boolean
  status?: ReactNode
  children: ReactNode
  className?: string
}

/** Casco comum a todos os nós: cabeçalho (ícone, título editável, estado, recolher, duplicar, excluir). */
export function NodeShell({ id, icon, title, accent, selected, label, width = 280, collapsed, status, children, className }: Props) {
  const updateData = useStore((s) => s.updateData)
  const removeNode = useStore((s) => s.removeNode)
  const duplicateNodes = useStore((s) => s.duplicateNodes)
  return (
    <div
      className={`vm-node ${selected ? 'is-selected' : ''} ${collapsed ? 'is-collapsed' : ''} ${className ?? ''}`}
      style={{ width, ['--node-color' as string]: accent }}
    >
      <div className="vm-node__header">
        <button
          className="icon-btn nodrag vm-node__fold"
          onClick={() => updateData(id, { collapsed: !collapsed })}
          aria-label={collapsed ? 'Expandir nó' : 'Recolher nó'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expandir' : 'Recolher'}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
        <span className="vm-node__icon">{icon}</span>
        <input
          className="vm-node__title nodrag"
          value={label ?? ''}
          placeholder={title}
          aria-label="Nome do nó"
          onChange={(e) => updateData(id, { label: e.target.value })}
          spellCheck={false}
        />
        {status}
        <div className="vm-node__actions">
          <button className="icon-btn nodrag" title="Duplicar com as ligações (Ctrl+D)" aria-label="Duplicar nó" onClick={() => duplicateNodes([id])}>
            <Copy size={13} />
          </button>
          <button className="icon-btn nodrag danger" title="Excluir" aria-label="Excluir nó" onClick={() => removeNode(id)}>
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <div className="vm-node__body">{children}</div>
    </div>
  )
}
