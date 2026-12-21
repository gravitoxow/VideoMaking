import {
  Clapperboard,
  Workflow,
  Settings2,
  ChevronDown,
  Download,
  Film,
  FolderOpen,
  HelpCircle,
  KeyRound,
  LayoutTemplate,
  Loader2,
  Moon,
  Play,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getBalance, type Balance } from '../lib/localApi'
import { formatUsd, useOutsideClick } from '../lib/hooks'
import { estimateNode, isRunning, runAll } from '../lib/runner'
import { useStore } from '../lib/store'
import { TEMPLATES, TEMPLATE_ICON, type Template } from '../lib/templates'
import type { GenData } from '../lib/types'
import { useStudio } from '../studio/api'
import { useTheme } from '../lib/theme'

interface Props {
  onTemplate: (t: Template) => void
  onExport: () => void
  onImport: () => void
  onClear: () => void
}

function SpendMeter() {
  const spend = useStore((s) => s.spend)
  const openSettings = useStore((s) => s.openSettings)
  if (!spend) return null
  const pct = spend.daily > 0 ? Math.min(100, (spend.today / spend.daily) * 100) : 0
  const tone = pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : ''
  return (
    <button
      className={`spend ${tone}`}
      onClick={() => openSettings('credits')}
      data-tip={`Gasto estimado de hoje (app + CLI + Claude). Limite diário: ${formatUsd(spend.daily)}. Clique para ajustar.`}
      data-tip-pos="bottom"
      aria-label={`Gasto de hoje ${formatUsd(spend.today)} de ${formatUsd(spend.daily)}`}
    >
      <span className="spend__row">
        Hoje <b>{formatUsd(spend.today)}</b>
        <span>/ {formatUsd(spend.daily)}</span>
      </span>
      <span className="spend__bar">
        <i style={{ width: `${pct}%` }} />
      </span>
    </button>
  )
}

/** Saldo da OpenRouter, quando a chave permite consultar. Atualiza depois de cada gasto registrado. */
function BalancePill() {
  const today = useStore((s) => s.spend?.today)
  const [balance, setBalance] = useState<Balance | null>(null)
  useEffect(() => {
    let live = true
    const read = (fresh: boolean) => void getBalance(fresh).then((b) => live && setBalance(b))
    read(true)
    const timer = setInterval(() => read(false), 5 * 60_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [today])
  if (balance?.usd == null) return null
  return (
    <a
      className={'balance' + (balance.usd < 1 ? ' low' : '')}
      href="https://openrouter.ai/settings/credits"
      target="_blank"
      rel="noreferrer"
      data-tip={balance.source === 'key' ? 'Quanto esta chave ainda pode gastar. Clique para colocar créditos.' : 'Saldo na OpenRouter. Clique para colocar créditos.'}
      data-tip-pos="bottom"
    >
      Saldo <b>{formatUsd(balance.usd)}</b>
    </a>
  )
}

function FlowMenu({ onTemplate, onExport, onImport, onClear }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const hasNodes = useStore((s) => s.nodes.length > 0)
  useOutsideClick(ref, () => setOpen(false), open)
  const act = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  return (
    <div className="menu" ref={ref} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button className={`btn btn--ghost ${open ? 'active' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <FolderOpen size={15} /> Fluxo <ChevronDown size={13} />
      </button>
      {open && (
        <div className="pop" role="menu">
          <div className="pop__label">
            <LayoutTemplate size={12} /> Começar de um modelo
          </div>
          {TEMPLATES.map((t) => {
            const Icon = TEMPLATE_ICON[t.id]
            return (
              <button key={t.id} className="pop__item" role="menuitem" onClick={act(() => onTemplate(t))}>
                <span className="pop__icon">{Icon && <Icon size={16} />}</span>
                <span>
                  <strong>{t.title}</strong>
                  <small>{t.description}</small>
                </span>
              </button>
            )
          })}
          <div className="pop__sep" />
          <button className="pop__item pop__item--row" role="menuitem" onClick={act(onExport)} disabled={!hasNodes}>
            <Download size={15} /> Exportar fluxo (arquivo .json)
          </button>
          <button className="pop__item pop__item--row" role="menuitem" onClick={act(onImport)}>
            <Upload size={15} /> Importar fluxo
          </button>
          <button className="pop__item pop__item--row danger" role="menuitem" onClick={act(onClear)} disabled={!hasNodes}>
            <Trash2 size={15} /> Limpar canvas
          </button>
        </div>
      )}
    </div>
  )
}

export function TopBar(props: Props) {
  const nodes = useStore((s) => s.nodes)
  const apiKey = useStore((s) => s.apiKey)
  const history = useStore((s) => s.history)
  const externalUnseen = useStore((s) => s.externalUnseen)
  const galleryOpen = useStore((s) => s.galleryOpen)
  const setGalleryOpen = useStore((s) => s.setGalleryOpen)
  const openSettings = useStore((s) => s.openSettings)
  const setHelpOpen = useStore((s) => s.setHelpOpen)
  const view = useStudio((s) => s.view)
  const setView = useStudio((s) => s.setView)

  const { theme, toggle: toggleTheme } = useTheme()

  const { pending, busy, total } = useMemo(() => {
    let pending = 0
    let busy = 0
    let total = 0
    let unknown = false
    for (const n of nodes) {
      if (n.type !== 'generate') continue
      const d = n.data as GenData
      if (d.run.status === 'running' || isRunning(n.id)) busy++
      else if (!d.result) {
        pending++
        const c = estimateNode(n.id)
        if (c == null) unknown = true
        else total += c
      }
    }
    return { pending, busy, total: unknown ? null : total }
  }, [nodes])

  const galleryCount = externalUnseen > 0 ? `+${externalUnseen}` : view === 'canvas' && history.length > 0 ? String(history.length) : null

  return (
    <header className="topbar">
      <div className="brand">
        <img src="/mark.svg" alt="" />
        <span>VideoMaking</span>
      </div>
      <nav className="viewtabs" aria-label="Área de trabalho">
        <button aria-pressed={view === 'studio'} className={view === 'studio' && !galleryOpen ? 'on' : ''} onClick={() => setView('studio')}>
          <Clapperboard size={17} /> Estúdio
        </button>
        <button aria-pressed={view === 'canvas'} className={view === 'canvas' && !galleryOpen ? 'on' : ''} onClick={() => setView('canvas')}>
          <Workflow size={17} /> Canvas
        </button>
        <button
          className={galleryOpen ? 'on' : ''}
          onClick={() => {
            if (!galleryOpen) useStore.getState().setGalleryTab(view === 'canvas' && externalUnseen ? 'claude' : view)
            setGalleryOpen(!galleryOpen)
          }}
          aria-pressed={galleryOpen}
        >
          <Film size={16} /> Galeria {galleryCount && <span className={externalUnseen ? 'badge badge--new' : 'badge'}>{galleryCount}</span>}
        </button>
      </nav>
      {view === 'canvas' && <FlowMenu {...props} />}
      <div className="topbar__spacer" />
      <BalancePill />
      <SpendMeter />
      <button
        className="btn btn--ghost btn--icon"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
        data-tip={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
        data-tip-pos="bottom"
      >
        {theme === 'dark' ? <Sun size={17} /> : <Moon size={16} />}
      </button>
      <button
        className="btn btn--ghost btn--icon"
        onClick={() => setHelpOpen(true)}
        aria-label="Ajuda e atalhos"
        data-tip="Ajuda e atalhos (?)"
        data-tip-pos="bottom"
      >
        <HelpCircle size={16} />
      </button>
      <button
        className={`btn btn--ghost key-btn ${apiKey ? 'ok' : 'missing'}`}
        aria-label={apiKey ? 'Configurações' : 'Adicionar chave'}
        onClick={() => openSettings('key')}
        data-tip={apiKey ? 'Configurações e chave da OpenRouter' : 'Falta a chave da OpenRouter'}
        data-tip-pos="bottom"
      >
        {apiKey ? <Settings2 size={17} /> : <KeyRound size={15} />} <span>{apiKey ? 'Configurações' : 'Adicionar chave'}</span>
      </button>
      {view === 'canvas' && <span className="topbar__divider" />}
      {view === 'canvas' && (
        <button
          className="btn btn--marker run-all"
          disabled={!pending}
          onClick={() => runAll()}
          data-tip={pending ? 'Gera só os nós que ainda não têm vídeo. Você confirma o custo antes (Ctrl+Enter).' : 'Nenhum nó pendente'}
          data-tip-pos="bottom"
        >
          {busy > 0 ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
          Gerar pendentes
          {pending > 0 && (
            <span className="run-all__meta">
              {pending}
              {total != null && total > 0 && <> por ≈ {formatUsd(total)}</>}
            </span>
          )}
        </button>
      )}
    </header>
  )
}
