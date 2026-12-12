import { AppTab } from '../desktop/AppTab'
import { isDesktop } from '../desktop/bridge'
import { Bot, Boxes, Coins, Copy, Eye, EyeOff, HardDrive, KeyRound, Loader2, RefreshCw, Rocket, ShieldCheck, X } from 'lucide-react'
import { StorageTab } from './StorageTab'
import { useEffect, useState } from 'react'
import { getSpend, localStatus, saveLimits, shareKey, type SpendSummary } from '../lib/localApi'
import { formatUsd, useEscape } from '../lib/hooks'
import { BUILTIN_MODELS, specFromApi } from '../lib/models'
import { DEFAULT_BASE_URL, OpenRouterClient } from '../lib/openrouter'
import { useStore, type SettingsTab } from '../lib/store'

export function SettingsModal() {
  const open = useStore((s) => s.settingsOpen)
  return open ? <SettingsInner /> : null
}

const TABS: { id: SettingsTab; label: string; icon: typeof KeyRound }[] = [
  { id: 'key', label: 'Chave', icon: KeyRound },
  { id: 'credits', label: 'Créditos', icon: Coins },
  { id: 'claude', label: 'Claude', icon: Bot },
  { id: 'models', label: 'Modelos', icon: Boxes },
  { id: 'storage', label: 'Arquivos', icon: HardDrive },
  ...(isDesktop ? [{ id: 'app' as SettingsTab, label: 'App', icon: Rocket }] : []),
]

function SettingsInner() {
  const setOpen = useStore((s) => s.setSettingsOpen)
  const tab = useStore((s) => s.settingsTab)
  const setTab = (t: SettingsTab) => useStore.setState({ settingsTab: t })
  useEscape(() => setOpen(false))
  const apiKey = useStore((s) => s.apiKey)
  const setApiKey = useStore((s) => s.setApiKey)
  const baseUrl = useStore((s) => s.baseUrl)
  const setBaseUrl = useStore((s) => s.setBaseUrl)
  const synced = useStore((s) => s.syncedModels)
  const setSynced = useStore((s) => s.setSyncedModels)
  const toast = useStore((s) => s.toast)
  const [draft, setDraft] = useState(apiKey)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState<'test' | 'sync' | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const share = useStore((s) => s.shareKeyWithTools)
  const setShare = useStore((s) => s.setShareKeyWithTools)
  const [toolsKey, setToolsKey] = useState<boolean | null>(null)

  const [spend, setSpend] = useState<SpendSummary | null>(null)
  const [lim, setLim] = useState({ daily: '', perVideo: '', confirmAbove: '' })

  useEffect(() => {
    localStatus().then((s) => setToolsKey(s ? s.hasKey : null))
    getSpend().then((s) => {
      setSpend(s)
      if (s) setLim({ daily: String(s.daily), perVideo: String(s.perVideo), confirmAbove: String(s.confirmAbove) })
    })
  }, [])

  async function saveLim() {
    const vals = { daily: Number(lim.daily), perVideo: Number(lim.perVideo), confirmAbove: Number(lim.confirmAbove) }
    if (Object.values(vals).some((v) => !Number.isFinite(v) || v < 0) || [lim.daily, lim.perVideo, lim.confirmAbove].some((v) => v.trim() === '')) {
      toast('Preencha os três limites com números (0 ou mais).', 'error')
      return
    }
    if (vals.perVideo > vals.daily) toast('Atenção: o limite por vídeo está maior que o limite do dia; o do dia é que vai valer.', 'info')
    const r = await saveLimits(vals)
    if (r) {
      setSpend(r)
      toast('Limites salvos (valem para o app, a CLI e o Claude).', 'success')
    } else toast('Não foi possível salvar os limites (API local indisponível).', 'error')
  }

  async function syncToolsKey(k: string) {
    if (await shareKey(k)) setToolsKey(!!k)
  }

  async function test() {
    setBusy('test')
    setInfo(null)
    try {
      const c = new OpenRouterClient(draft.trim(), baseUrl)
      const k = await c.keyInfo()
      let credits = ''
      try {
        const cr = await c.credits()
        credits = ` · saldo ${formatUsd(cr.data.total_credits - cr.data.total_usage)}`
      } catch {
        /* chaves sem permissão de créditos */
      }
      setApiKey(draft)
      if (share) await syncToolsKey(draft.trim())
      setInfo(`✓ Chave válida${k.data.label ? ` (${k.data.label})` : ''}${credits}`)
    } catch (e) {
      setInfo(`✗ ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(null)
    }
  }

  async function sync() {
    setBusy('sync')
    try {
      const c = new OpenRouterClient((draft || apiKey).trim(), baseUrl)
      const res = await c.listVideoModels()
      const specs = res.data.map((raw) => specFromApi(raw, BUILTIN_MODELS.find((b) => b.id === raw.id)))
      setSynced(specs)
      toast(`${specs.length} modelos de vídeo sincronizados.`, 'success')
    } catch (e) {
      toast(`Falha ao sincronizar: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="modal modal--settings" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header>
          <h2 id="settings-title">Configurações</h2>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              <t.icon size={13} /> {t.label}
              {t.id === 'key' && !apiKey && <i className="tab-dot" />}
            </button>
          ))}
        </div>

        {tab === 'app' && <AppTab />}
        {tab === 'storage' && <StorageTab />}
        {tab === 'key' && (
          <>
        <section>
          <label className="field__label">Chave de API da OpenRouter</label>
          <div className="key-input">
            <input
              className="vm-input"
              type={show ? 'text' : 'password'}
              value={draft}
              placeholder="sk-or-v1-…"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className="icon-btn" onClick={() => setShow(!show)} title={show ? 'Esconder' : 'Mostrar'}>
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <div className="modal-actions">
            <button className="btn btn--primary" disabled={!draft.trim() || busy !== null} onClick={test}>
              {busy === 'test' ? <Loader2 className="spin" size={14} /> : <ShieldCheck size={14} />} Salvar e testar
            </button>
            {apiKey && (
              <button
                className="btn btn--ghost"
                onClick={() => {
                  setApiKey('')
                  setDraft('')
                  if (share) syncToolsKey('')
                  setInfo(null)
                }}
              >
                Remover chave
              </button>
            )}
            <a className="link-btn" href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">
              Criar chave ↗
            </a>
          </div>
          {info && <p className={`hint ${info.startsWith('✓') ? 'ok' : 'bad'}`}>{info}</p>}
          <p className="hint">
            A chave fica salva neste navegador (e em .env.local, se você deixar o Claude usar) e só é enviada para a OpenRouter. Ela nunca vai para o repositório.
          </p>
        </section>

        <details className="advanced">
          <summary>Avançado</summary>
          <label className="field__label">URL base da API</label>
          <input className="vm-input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <p className="hint">
            Padrão: <code>{DEFAULT_BASE_URL}</code> (proxy local do Vite para https://openrouter.ai/api/v1). Use a URL direta se hospedar o app em outro lugar.
          </p>
        </details>
          </>
        )}
        {tab === 'credits' && (
        <section>
          <label className="field__label">
            <Coins size={12} /> Proteção de créditos
          </label>
          {spend ? (
            <>
              <div className="budget">
                <div className="budget__bar">
                  <i className="budget__run" style={{ width: `${spend.daily > 0 ? Math.min(100, (spend.today / spend.daily) * 100) : 0}%` }} />
                </div>
                <div className="budget__text">
                  <span>
                    Gasto estimado hoje: <b>{formatUsd(spend.today)}</b>
                  </span>
                  <span>limite {formatUsd(spend.daily)}</span>
                </div>
              </div>
              <p className="hint">
                Soma o app, a CLI, o Claude e o Estúdio. Toda geração pede confirmação com o custo antes de enviar, e quando o vídeo termina a
                estimativa é trocada pelo custo real cobrado.
                {spend.unknownToday ? ` Hoje ${spend.unknownToday} envio(s) com preço desconhecido ainda não entraram na conta.` : ''}
              </p>
              <div className="limits">
                <label>
                  Limite por dia (US$)
                  <input className="vm-input" type="number" min={0} step={1} value={lim.daily} onChange={(e) => setLim({ ...lim, daily: e.target.value })} />
                </label>
                <label>
                  Máx. por vídeo (US$)
                  <input className="vm-input" type="number" min={0} step={0.5} value={lim.perVideo} onChange={(e) => setLim({ ...lim, perVideo: e.target.value })} />
                </label>
                <label>
                  Claude confirma acima de (US$)
                  <input className="vm-input" type="number" min={0} step={0.5} value={lim.confirmAbove} onChange={(e) => setLim({ ...lim, confirmAbove: e.target.value })} />
                </label>
              </div>
              <div className="modal-actions">
                <button className="btn btn--soft" onClick={saveLim}>
                  Salvar limites
                </button>
              </div>
            </>
          ) : (
            <p className="hint">Limites indisponíveis (rode o app com npm run dev). A confirmação de custo continua ativa.</p>
          )}
        </section>

        )}
        {tab === 'claude' && (
        <section>
          <label className="field__label">
            <Bot size={12} /> Conectar ao Claude
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={share}
              onChange={(e) => {
                setShare(e.target.checked)
                syncToolsKey(e.target.checked ? apiKey : '')
              }}
            />
            Deixar o Claude e a CLI usarem esta chave (salva em <code>.env.local</code>, fora do git)
          </label>
          <p className="hint">
            {toolsKey === null
              ? 'API local indisponível (rode o app com npm run dev).'
              : toolsKey
                ? '✓ Claude/CLI já têm acesso à chave.'
                : 'Claude/CLI ainda sem chave.'}
          </p>
          <p className="hint">
            Para o Claude Desktop gerar vídeos por você, rode uma vez no terminal desta pasta e reinicie o Claude:
          </p>
          <div className="cmd">
            <code>npm run conectar-claude</code>
            <button
              className="icon-btn"
              title="Copiar"
              onClick={() => {
                navigator.clipboard.writeText('npm run conectar-claude')
                toast('Comando copiado.', 'success')
              }}
            >
              <Copy size={13} />
            </button>
          </div>
        </section>

        )}
        {tab === 'models' && (
        <section>
          <label className="field__label">Modelos de vídeo</label>
          <p className="hint">
            {synced.length
              ? `${synced.length} modelos sincronizados da OpenRouter (inclui limites e preços atualizados).`
              : 'Usando a definição embutida do HappyWan. Sincronize para trazer todos os modelos de vídeo da OpenRouter e os limites mais recentes.'}
          </p>
          <div className="modal-actions">
            <button className="btn btn--ghost" disabled={!(draft || apiKey) || busy !== null} onClick={sync}>
              {busy === 'sync' ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />} Sincronizar modelos
            </button>
            {synced.length > 0 && (
              <button className="btn btn--ghost" onClick={() => setSynced([])}>
                Voltar ao padrão
              </button>
            )}
          </div>
        </section>
        )}
      </div>
    </div>
  )
}
