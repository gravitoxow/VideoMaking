import { bindDialog } from '../lib/dialog'
import { Keyboard, X } from 'lucide-react'
import { useStore } from '../lib/store'
import { KIND_COLOR, KIND_LABEL, type DataKind } from '../lib/types'

import { useStudio } from '../studio/api'

const STUDIO_KEYS: [string, string][] = [
  ['Alt+1 a 9', 'Ir da ideia à publicação com o projeto aberto'],
  ['Ctrl+S', 'Salvar o campo de texto em edição'],
  ['Ctrl+Enter', 'Enviar a mensagem no chat do plano'],
  ['←|→', 'Navegar no visualizador de imagens'],
  ['Esc', 'Fechar a janela ou sair do modo foco'],
  ['?', 'Abrir esta ajuda'],
]
const SHORTCUTS: [string, string][] = [
  ['Ctrl+Enter', 'Gerar o nó selecionado (ou todos os pendentes)'],
  ['Ctrl+Z', 'Desfazer (nós e ligações)'],
  ['Ctrl+Shift+Z|Ctrl+Y', 'Refazer'],
  ['Ctrl+D', 'Duplicar a seleção com as ligações'],
  ['Ctrl+C|Ctrl+V', 'Copiar e colar nós, imagens ou texto'],
  ['Clique duplo no fundo', 'Adicionar um nó ali'],
  ['Soltar a ligação no vazio', 'Criar o nó que falta, já ligado'],
  ['Delete', 'Apagar o nó ou a ligação selecionada'],
  ['Arrastar o fundo', 'Mover a tela'],
  ['Roda do mouse', 'Zoom'],
  ['?', 'Abrir esta ajuda'],
]

const KINDS: DataKind[] = ['text', 'image', 'video', 'audio']

export function HelpModal() {
  const studio = useStudio((s) => s.view === 'studio')
  const open = useStore((s) => s.helpOpen)
  const setOpen = useStore((s) => s.setHelpOpen)
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} ref={bindDialog} role="dialog" aria-modal="true" aria-labelledby="help-title">
        <header>
          <h2 id="help-title">
            <Keyboard size={18} /> Ajuda e atalhos
          </h2>
          <button className="icon-btn" onClick={() => setOpen(false)} data-dialog-close aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        {studio ? (
          <>
            <section>
              <span className="field__label">Do roteiro ao curta</span>
              <p className="hint">
                Crie ou abra um projeto. Use as tiras coloridas no topo para planejar as cenas, preparar as imagens e gerar os vídeos. O rodapé leva à
                próxima etapa.
              </p>
            </section>
            <section>
              <span className="field__label">Antes de gerar</span>
              <p className="hint">
                Confira os modelos e o orçamento à direita. As consultas ao Diretor usam créditos. Montar, cortar e exportar no computador são
                operações gratuitas.
              </p>
            </section>
          </>
        ) : (
          <>
            <section>
              <span className="field__label">Como funciona</span>
              <p className="hint">
                Adicione nós pela barra à esquerda, ligue as bolinhas coloridas ao nó <b>Gerar vídeo</b> e clique em <b>Gerar</b>. Antes de gastar, o
                app sempre mostra o custo e pede a sua confirmação.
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
          </>
        )}
        <section>
          <span className="field__label">Atalhos</span>
          <dl className="shortcuts">
            {(studio ? STUDIO_KEYS : SHORTCUTS).map(([k, d]) => (
              <div key={k}>
                <dt>
                  {k.includes(' ') ? (
                    <span>{k}</span>
                  ) : (
                    k.split('|').map((combo, ci) => (
                      <span key={ci} className="keys">
                        {ci > 0 && <em>ou</em>}
                        {combo.split('+').map((key, i) => (
                          <kbd key={i}>{key}</kbd>
                        ))}
                      </span>
                    ))
                  )}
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
