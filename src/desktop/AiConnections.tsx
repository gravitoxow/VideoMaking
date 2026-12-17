// Configurações → IAs: conecta o MCP do VideoMaking ao Claude Desktop, Codex (ChatGPT), Cursor, Gemini CLI e VS Code.
import { Check, Copy, Link2, Loader2, RefreshCw, Unplug } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { desktop, isDesktop, type AiClient } from './bridge'
import './desktop.css'

const CLI_IDS = ['claude', 'codex', 'cursor', 'gemini', 'vscode']

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text)
  useStore.getState().toast(`${what} copiado.`, 'success')
}

function CmdLine({ cmd }: { cmd: string }) {
  return (
    <div className="cmd">
      <code>{cmd}</code>
      <button className="icon-btn" title="Copiar" aria-label={`Copiar ${cmd}`} onClick={() => copy(cmd, 'Comando')}>
        <Copy size={13} />
      </button>
    </div>
  )
}

export function AiConnections() {
  const toast = useStore((s) => s.toast)
  const can = isDesktop && !!desktop.listAiClients
  const [clients, setClients] = useState<AiClient[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [last, setLast] = useState<{ id: string; lines: string[]; next?: string } | null>(null)

  const refresh = useCallback(() => {
    if (can) desktop.listAiClients!().then(setClients).catch(() => setClients([]))
  }, [can])
  useEffect(refresh, [refresh])

  async function act(c: AiClient, remove: boolean) {
    setBusy(c.id)
    try {
      const r = remove ? await desktop.disconnectAi!(c.id) : await desktop.connectAi!(c.id)
      setLast({ id: c.id, lines: r.lines, next: r.next })
      const short = c.name.split(' (')[0]
      toast(r.ok ? (remove ? `${short} desconectado.` : `${short} conectado! Feche e abra o ${short} para ele ver o VideoMaking.`) : r.lines[0] ?? 'Não deu certo.', r.ok ? 'success' : 'error')
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(null)
      refresh()
    }
  }

  async function copySnippet(kind: 'json' | 'toml') {
    const s = await desktop.getMcpSnippets!()
    copy(kind === 'json' ? s.json : s.toml, kind === 'json' ? 'Configuração JSON' : 'Configuração TOML')
  }

  if (!can) {
    return (
      <>
        <p className="hint">
          Para uma IA gerar vídeos por você, conecte o servidor MCP do VideoMaking a ela. Rode no terminal desta pasta e reinicie o app da IA:
        </p>
        <CmdLine cmd="npm run conectar -- codex" />
        <p className="hint">
          Troque <code>codex</code> por {CLI_IDS.filter((i) => i !== 'codex').map((i, k) => (
            <span key={i}>
              {k ? ', ' : ''}
              <code>{i}</code>
            </span>
          ))}
          . <code>npm run conectar</code> sozinho mostra o que já está conectado, e <code>npm run conectar -- --mostrar</code> imprime a configuração para
          colar em outro app.
        </p>
      </>
    )
  }

  return (
    <>
      <p className="hint">
        Conecte o VideoMaking à IA que você usa. Ela passa a escrever o prompt, mostrar o custo e gerar o vídeo com a sua chave, respeitando os mesmos
        limites de gasto do app. Os vídeos aparecem na Galeria, aba IAs / CLI.
      </p>
      <div className="ai-list">
        {(clients ?? []).map((c) => {
          const state = c.connected ? (c.current ? 'ok' : 'warn') : 'idle'
          return (
            <div key={c.id} className="ai-row">
              <div className="ai-row__name">
                <strong>{c.name}</strong>
                <span className={`pill pill--${state}`}>
                  <i />
                  {c.connected ? (c.current ? 'Conectado' : 'Caminho antigo') : c.installed ? 'Não conectado' : 'Não encontrado'}
                </span>
              </div>
              <div className="ai-row__actions">
                {c.connected && (
                  <button className="icon-btn" title={`Desconectar do ${c.name}`} aria-label={`Desconectar do ${c.name}`} disabled={busy !== null} onClick={() => act(c, true)}>
                    <Unplug size={13} />
                  </button>
                )}
                <button
                  className={`btn btn--sm ${c.connected && c.current ? 'btn--ghost' : 'btn--soft'}`}
                  disabled={busy !== null || !c.canConnect}
                  title={c.canConnect ? undefined : `Instale e abra o ${c.name} uma vez antes de conectar`}
                  onClick={() => act(c, false)}
                >
                  {busy === c.id ? <Loader2 size={12} className="spin" /> : c.connected && c.current ? <RefreshCw size={12} /> : <Link2 size={12} />}
                  {c.connected ? (c.current ? 'Reconectar' : 'Atualizar') : 'Conectar'}
                </button>
              </div>
              {c.error && <p className="hint bad ai-row__note">{c.error}</p>}
              {last?.id === c.id && last.next && (
                <p className="hint ai-row__note">
                  <Check size={12} /> {last.next}
                </p>
              )}
            </div>
          )
        })}
        {clients === null && (
          <p className="hint">
            <Loader2 size={12} className="spin" /> Procurando os apps de IA neste computador…
          </p>
        )}
      </div>
      <p className="hint">
        ChatGPT: o Codex roda dentro do app do ChatGPT para computador, então conectar o Codex já vale lá. O chat comum do ChatGPT (site) só aceita servidores
        MCP na internet, e este roda no seu computador.
      </p>
      <p className="hint">Outro app com MCP? Copie a configuração e cole no arquivo de servidores MCP dele:</p>
      <div className="row">
        <button className="btn btn--sm btn--ghost" onClick={() => copySnippet('json')}>
          <Copy size={12} /> Copiar JSON (mcpServers)
        </button>
        <button className="btn btn--sm btn--ghost" onClick={() => copySnippet('toml')}>
          <Copy size={12} /> Copiar TOML (Codex)
        </button>
      </div>
    </>
  )
}
