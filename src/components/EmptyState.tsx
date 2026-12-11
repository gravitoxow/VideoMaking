import { Check, KeyRound, MousePointerClick, Play } from 'lucide-react'
import { useStore } from '../lib/store'
import { TEMPLATES, TEMPLATE_ICON, type Template } from '../lib/templates'

/** Tela inicial (canvas vazio): passo a passo e pontos de partida. */
export function EmptyState({ onTemplate }: { onTemplate: (t: Template) => void }) {
  const apiKey = useStore((s) => s.apiKey)
  const openSettings = useStore((s) => s.openSettings)
  return (
    <div className="empty">
      <div className="empty__hero">
        <h1>
          Crie vídeos com <span className="grad">nós</span>
        </h1>
        <p>Conecte textos, imagens, vídeos e áudios a um nó de geração e transforme tudo em vídeo.</p>
      </div>

      <ol className="steps">
        <li className={apiKey ? 'is-done' : 'is-now'}>
          <span className="steps__n">{apiKey ? <Check size={14} /> : <KeyRound size={14} />}</span>
          <div>
            <strong>{apiKey ? 'Chave da OpenRouter conectada' : 'Adicione sua chave da OpenRouter'}</strong>
            <small>{apiKey ? 'Tudo certo para gerar.' : 'Ela fica só no seu computador.'}</small>
            {!apiKey && (
              <button className="btn btn--primary btn--sm" onClick={() => openSettings('key')}>
                Adicionar chave
              </button>
            )}
          </div>
        </li>
        <li className={apiKey ? 'is-now' : ''}>
          <span className="steps__n">
            <MousePointerClick size={14} />
          </span>
          <div>
            <strong>Escolha um ponto de partida</strong>
            <small>Ou adicione nós pela barra à esquerda.</small>
          </div>
        </li>
        <li>
          <span className="steps__n">
            <Play size={14} />
          </span>
          <div>
            <strong>Confira o custo e gere</strong>
            <small>Você confirma o valor antes de gastar.</small>
          </div>
        </li>
      </ol>

      <div className="empty__grid">
        {TEMPLATES.map((t) => {
          const Icon = TEMPLATE_ICON[t.id]
          return (
            <button key={t.id} className="empty__card" onClick={() => onTemplate(t)}>
              <span className="empty__icon">{Icon && <Icon size={18} />}</span>
              <strong>{t.title}</strong>
              <small>{t.description}</small>
            </button>
          )
        })}
      </div>
      <p className="hint">Dica: arraste imagens, vídeos e áudios do seu computador direto para o canvas.</p>
    </div>
  )
}
