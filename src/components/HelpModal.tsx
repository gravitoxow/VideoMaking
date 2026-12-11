import { Keyboard, X } from 'lucide-react'
import { useEscape } from '../lib/hooks'
import { useStore } from '../lib/store'
import { KIND_COLOR, KIND_LABEL, type DataKind } from '../lib/types'

const SHORTCUTS: [string, string][] = [
  ['Ctrl+Enter', 'Gerar o nó selecionado (ou todos os pendentes)'],
  ['Ctrl+Z', 'Desfazer (nós e ligações)'],
  ['Ctrl+Shift+Z|Ctrl+Y', 'Refazer'],
  ['Ctrl+D', 'Duplicar o nó selecionado'],
  ['Delete', 'Apagar o nó ou a ligação selecionada'],
  ['Arrastar o fundo', 'Mover a tela'],
  ['Roda do mouse', 'Zoom'],
  ['?', 'Abrir esta ajuda'],
]

const KINDS: DataKind[] = ['text', 'image', 'video', 'audio']

export function HelpModal() {
  const open = useStore((s) => s.helpOpen)
  const setOpen = useStore((s) => s.setHelpOpen)
  useEscape(() => setOpen(false), open)
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="help-title">
        <header>
          <h2 id="help-title">
            <Keyboard size={18} /> Ajuda e atalhos
          </h2>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <section>
          <span className="field__label">Como funciona</span>
          <p className="hint">
            Adicione nós pela barra à esquerda, ligue as bolinhas coloridas ao nó <b>Gerar vídeo</b> e clique em <b>Gerar</b>. Antes de gastar,
            o app sempre mostra o custo e pede a sua confirmação.
          </p>
        </section>
        <section>
          <span className="field__label">Cores das ligações</span>
          <div className="legend">
            {KINDS.map((k) => (
              <span key={k} className="legend__item">
                <i style={{ background: KIND_COLOR[k] }} />
                {KIND_LABEL[k]}
              </span>
            ))}
          </div>
          <p className="hint">Só ligações do mesmo tipo são aceitas. Uma ligação inválida fica vermelha e é recusada.</p>
        </section>
        <section>
          <span className="field__label">Atalhos</span>
          <dl className="shortcuts">
            {SHORTCUTS.map(([k, d]) => (
              <div key={k}>
                <dt>
                  {k.includes(' ') ? <span>{k}</span> : k.split('|').map((combo, ci) => (
                    <span key={ci} className="keys">
                      {ci > 0 && <em>ou</em>}
                      {combo.split('+').map((key, i) => (
                        <kbd key={i}>{key}</kbd>
                      ))}
                    </span>
                  ))}
                </dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  )
}
