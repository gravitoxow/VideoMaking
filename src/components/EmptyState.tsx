import { ArrowUpRight, Clapperboard, FileUp, Image as ImageIcon, Import, Music, Type, Video, Workflow, type LucideIcon } from 'lucide-react'
import { KIND_COLOR } from '../lib/types'
import { TEMPLATES, type Template } from '../lib/templates'

const icons: Record<string, [LucideIcon, string]> = {
  t: [Type, KIND_COLOR.text],
  i: [ImageIcon, KIND_COLOR.image],
  a: [Music, KIND_COLOR.audio],
  v: [Video, KIND_COLOR.video],
  g: [Clapperboard, 'var(--accent)'],
}
const chains: Record<string, string[]> = { t2v: ['t'], i2v: ['i', 't'], flf: ['i', 'i', 't'], r2v: ['i', 'i', 'v', 'a', 't'], extend: ['t', 't'] }
function SymbolNode({ x, y, kind }: { x: number; y: number; kind: string }) {
  const [Icon, color] = icons[kind]
  return (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <rect x="-18" y="-13" width="36" height="26" rx="5" fill="var(--card-2)" stroke={color} strokeOpacity=".72" />
      <Icon x={-7} y={-7} size={14} color={color} />
      <circle cx="18" cy="0" r="2" fill={color} />
    </g>
  )
}
function Diagram({ id }: { id: string }) {
  const inputs = chains[id] ?? ['t']
  const extend = id === 'extend'
  return (
    <svg viewBox="0 0 204 97" className="flow-diagram" aria-hidden="true">
      {inputs.map((kind, i) => {
        const x = inputs.length > 3 ? (i % 2 ? 87 : 32) : extend ? 33 : 47
        const y =
          inputs.length > 3
            ? i % 2
              ? Math.floor(i / 2) * 32 + 32
              : Math.floor(i / 2) * 32 + 16
            : 48 + (i - (inputs.length - 1) / 2) * (inputs.length === 2 ? 40 : 32)
        const endX = extend ? (i === 0 ? 86 : 155) : 139
        const endY = extend && i === 0 ? 28 : 48 + (i - (inputs.length - 1) / 2) * 4
        const center = (x + 18 + endX) / 2
        return (
          <g key={i}>
            <path
              d={`M${x + 18} ${y} C${center} ${y} ${center} ${endY} ${endX} ${endY}`}
              stroke={icons[kind][1]}
              strokeOpacity=".82"
              strokeWidth="1.3"
              fill="none"
            />
            <SymbolNode kind={kind} x={x} y={y} />
          </g>
        )
      })}
      {extend && (
        <>
          <path d="M122 28 C142 28 138 44 155 44" stroke={KIND_COLOR.video} strokeWidth="1.5" fill="none" />
          <SymbolNode kind="g" x={104} y={28} />
        </>
      )}
      <SymbolNode kind="g" x={extend ? 173 : 157} y={48} />
    </svg>
  )
}

export function EmptyState({ onTemplate, onImport }: { onTemplate: (t: Template) => void; onImport: () => void }) {
  return (
    <div className="canvas-intro">
      <section>
        <header>
          <Workflow size={17} /> Canvas
        </header>
        <h1>Monte um fluxo de vídeo</h1>
        <p>Comece com um fluxo pronto ou arraste os nós da barra lateral. Você pode ajustar tudo antes de gerar.</p>
        <div className="flow-grid">
          {TEMPLATES.map((t) => (
            <button key={t.id} onClick={() => onTemplate(t)} className="flow-card">
              <Diagram id={t.id} />
              <strong>
                {t.title}
                <ArrowUpRight size={16} />
              </strong>
              <small>{t.description}</small>
            </button>
          ))}
          <button className="flow-card flow-import" onClick={onImport}>
            <span>
              <FileUp size={27} />
            </span>
            <strong>
              Importar fluxo
              <Import size={15} />
            </strong>
            <small>Abra um arquivo JSON exportado pelo VideoMaking.</small>
          </button>
        </div>
        <footer>Solte imagens, áudios e vídeos aqui para usá-los como referências.</footer>
      </section>
    </div>
  )
}
