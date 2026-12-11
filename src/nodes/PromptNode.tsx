import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Type } from 'lucide-react'
import { useStore } from '../lib/store'
import { KIND_COLOR, type PromptNode as PN } from '../lib/types'
import { NodeShell, StatusPill } from './NodeShell'

export function PromptNode({ id, data, selected }: NodeProps<PN>) {
  const updateData = useStore((s) => s.updateData)
  const words = data.text.trim() ? data.text.trim().split(/\s+/).length : 0
  return (
    <NodeShell
      id={id}
      icon={<Type size={14} />}
      title="Texto / Prompt"
      accent={KIND_COLOR.text}
      selected={selected}
      label={data.label}
      width={300}
      collapsed={data.collapsed}
      status={!data.text.trim() ? <StatusPill tone="warn">Vazio</StatusPill> : undefined}
    >
      {data.collapsed ? (
        <p className="vm-clamp">{data.text || 'Sem texto ainda'}</p>
      ) : (
        <>
          <textarea
            className="vm-textarea nodrag nowheel"
            rows={6}
            value={data.text}
            aria-label="Texto do prompt"
            placeholder="Descreva a cena: assunto, ação, câmera, luz, estilo…"
            onChange={(e) => updateData(id, { text: e.target.value })}
          />
          <div className="vm-meta">
            <span>
              {words} {words === 1 ? 'palavra' : 'palavras'} · {data.text.length} caracteres
            </span>
          </div>
        </>
      )}
      <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR.text }} title="Saída de texto: ligue ao Prompt de um nó Gerar vídeo" />
    </NodeShell>
  )
}
