import { Download, RefreshCw, Rocket, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useEscape } from '../lib/hooks'
import { useStore } from '../lib/store'
import { desktop, isDesktop, type UpdateState } from './bridge'
import './desktop.css'

/** Texto simples com "• item" vira lista; o resto vira parágrafo. */
function Notes({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  return (
    <div className="notes">
      {lines.map((l, i) =>
        l.startsWith('•') || l.startsWith('- ') || l.startsWith('* ') ? (
          <p key={i} className="notes__li">
            {l.replace(/^[•\-*]\s*/, '')}
          </p>
        ) : (
          <p key={i} className={l.startsWith('#') ? 'notes__h' : undefined}>
            {l.replace(/^#+\s*/, '')}
          </p>
        ),
      )}
    </div>
  )
}

export function useUpdateState() {
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    if (!isDesktop) return
    desktop.getInfo().then((i) => setState(i.update))
    return desktop.onUpdate(setState)
  }, [])
  return state
}

/** Aviso no canto da tela (baixando / pronto para reiniciar) + tela "O que há de novo". */
export function UpdateCenter() {
  const state = useUpdateState()
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [showNotes, setShowNotes] = useState(false)
  const [whatsNew, setWhatsNew] = useState<{ version: string; notes: string } | null>(null)

  // Primeira abertura: se o app está sem chave mas existe uma em .env.local, usa essa.
  useEffect(() => {
    if (!isDesktop) return
    const oldKey=useStore.getState().apiKey
    if(oldKey) {
      if(oldKey!=='vm-desktop') desktop.saveKey(oldKey).then(()=>useStore.getState().setApiKey('vm-desktop')).catch(()=>useStore.getState().toast('Salve sua chave novamente para usar o cofre.','error'))
      return
    }
    desktop.getSavedKey().then((k) => {
      if (k && !useStore.getState().apiKey) {
        useStore.getState().setApiKey(k)
        useStore.getState().toast('Sua chave da OpenRouter foi carregada da pasta de dados.', 'success')
      }
    })
  }, [])

  useEffect(() => {
    if (isDesktop) desktop.getWhatsNew().then(setWhatsNew)
  }, [])

  function closeWhatsNew() {
    setWhatsNew(null)
    if (isDesktop) desktop.dismissWhatsNew()
  }
  useEscape(closeWhatsNew, !!whatsNew)

  if (!isDesktop) return null
  const ready = state?.status === 'ready'
  const downloading = state?.status === 'downloading'
  const hidden = state?.version && dismissed === state.version && ready

  return (
    <>
      {(ready || downloading) && !hidden && state && (
        <div className="update-toast" role="status">
          <div className="update-toast__head">
            {ready ? <Rocket size={16} /> : <Download size={16} />}
            <b>{ready ? `VideoMaking ${state.version} está pronto` : `Baixando a versão ${state.version}…`}</b>
            {ready && (
              <button className="icon-btn" aria-label="Lembrar depois" onClick={() => setDismissed(state.version ?? null)}>
                <X size={14} />
              </button>
            )}
          </div>
          {downloading && (
            <div className="update-toast__bar">
              <i style={{ width: `${state.percent ?? 0}%` }} />
            </div>
          )}
          {ready && (
            <>
              <p className="hint">
                {state.big ? 'Esta é uma atualização grande, com novidades.' : 'Pequena melhoria.'} Seus dados, chave e projetos continuam como estão.
                Se você fechar o app, ele instala sozinho.
              </p>
              {state.notes && (
                <>
                  <button className="link-btn" onClick={() => setShowNotes((v) => !v)}>
                    {showNotes ? 'Esconder o que mudou' : 'Ver o que mudou'}
                  </button>
                  {showNotes && <Notes text={state.notes} />}
                </>
              )}
              <div className="update-toast__actions">
                <button className="btn btn--primary" onClick={() => desktop.installUpdate()}>
                  <RefreshCw size={14} /> Reiniciar e atualizar
                </button>
                <button className="btn" onClick={() => setDismissed(state.version ?? null)}>
                  Depois
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {whatsNew && (
        <div className="modal-backdrop" onMouseDown={closeWhatsNew}>
          <div className="modal whatsnew" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="wn-title">
            <header>
              <h2 id="wn-title">
                <Sparkles size={18} /> O que há de novo · versão {whatsNew.version}
              </h2>
              <button className="icon-btn" onClick={closeWhatsNew} aria-label="Fechar">
                <X size={16} />
              </button>
            </header>
            <section>
              {whatsNew.notes ? <Notes text={whatsNew.notes} /> : <p className="hint">Melhorias gerais e correções.</p>}
              <div className="update-toast__actions">
                <button className="btn btn--primary" onClick={closeWhatsNew}>
                  Entendi, vamos lá
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  )
}
