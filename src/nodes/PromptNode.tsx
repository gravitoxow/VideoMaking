import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Type } from 'lucide-react'
import { useStore } from '../lib/store'
import { KIND_COLOR, type PromptNode as PN } from '../lib/types'
import { NodeShell } from './NodeShell'

export function PromptNode({ id, data, selected }: NodeProps<PN>) {
  const updateData = useStore((s) => s.updateData)
  return (
    <NodeShell id={id} icon={<Type size={14} />} title="Texto / Prompt" accent={KIND_COLOR.text} selected={selected} label={data.label} width={300}>
      <textarea
        className="vm-textarea nodrag nowheel"
        rows={6}
        value={data.text}
        placeholder="Descreva a cena: assunto, ação, câmera, luz, estilo…"
        onChange={(e) => updateData(id, { text: e.target.value })}
      />
      <div className="vm-meta">
        <span>{data.text.length} caracteres</span>
        <span className="kind-pill" style={{ color: KIND_COLOR.text }}>texto →</span>
      </div>
      <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR.text }} />
    </NodeShell>
  )
}
