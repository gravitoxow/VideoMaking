import { FolderOpen, Loader2, RefreshCw, Rocket, Bot } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { desktop, isDesktop } from './bridge'
import { useUpdateState } from './UpdateCenter'

export function AppTab() {
  const state = useUpdateState()
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null)
  useEffect(() => {
    if (isDesktop) desktop.getInfo().then(setInfo)
  }, [])
  if (!isDesktop) return null
  const s = state?.status
  return (
    <>
      <section>
        <span className="field__label">Versão</span>
        <p>
          VideoMaking <b>{info?.version ?? '…'}</b>
        </p>
        <p className="hint">
          {s === 'checking' && 'Procurando atualizações…'}
          {s === 'uptodate' && (state?.dev ? 'Modo de desenvolvimento: atualização automática desligada.' : 'Você está na versão mais nova.')}
          {s === 'downloading' && `Baixando a versão ${state?.version} (${state?.percent ?? 0}%)…`}
          {s === 'ready' && `A versão ${state?.version} está pronta. Reinicie para instalar.`}
          {s === 'error' && `Não consegui verificar agora (${state?.error ?? 'sem conexão'}). Tento de novo sozinho mais tarde.`}
          {(s === 'idle' || !s) && 'O app procura atualizações sozinho ao abrir e a cada 4 horas.'}
        </p>
        <div className="row">
          {s === 'ready' ? (
            <button className="btn btn--primary" onClick={() => desktop.installUpdate()}>
              <Rocket size={14} /> Reiniciar e atualizar
            </button>
          ) : (
            <button className="btn" disabled={s === 'checking' || s === 'downloading'} onClick={() => desktop.checkForUpdates()}>
              {s === 'checking' ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Procurar atualizações
            </button>
          )}
        </div>
      </section>
      <section>
        <span className="field__label">Seus dados</span>
        <p className="hint">
          Chave, vídeos, projetos do Estúdio, referências e prompts ficam nesta pasta, fora do programa. Atualizar ou reinstalar não apaga nada:
          <br />
          <code>{info?.dataDir}</code>
        </p>
        <div className="row">
          <button className="btn" onClick={() => desktop.openDataFolder()}>
            <FolderOpen size={14} /> Abrir pasta
          </button>
          <button className="btn" onClick={() => useStore.setState({ settingsTab: 'claude' })}>
            <Bot size={14} /> Conectar a uma IA (Claude, Codex…)
          </button>
        </div>
      </section>
    </>
  )
}
