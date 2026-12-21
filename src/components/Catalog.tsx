import { Check, Loader2, RefreshCw, Search, Settings2, X, type LucideIcon } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { bindDialog } from '../lib/dialog'
import './catalog.css'

export interface Option {
  key: string
  name: string
  detail: string
  badges?: string[]
  price?: string
  created?: number | null
  active?: boolean
}

type Facets = Record<string, string>

export function Tabs({ options, selected, change }: { options: Facets; selected: string; change: (id: string) => void }) {
  return (
    <div className="catalog-tabs">
      {Object.entries(options).map(([k, label]) => (
        <button key={k} aria-pressed={selected === k} onClick={() => change(k)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export interface CatalogSection<T> {
  title: string
  note?: string
  options: T[]
}

/** Janela de escolha de modelo, usada no Canvas e no Estúdio: lista com busca à esquerda, ficha à direita. */
export function Catalog<T extends Option>({
  options,
  filters,
  initial = 'all',
  filterList,
  sections,
  title,
  subtitle,
  icon: Icon,
  onClose,
  children,
  choose,
  disabled,
  action,
  reload,
  mode,
  extra,
  auto,
  autoLabel,
  configure,
  blocked,
  footnote,
}: {
  options: T[]
  title: string
  subtitle: string
  icon: LucideIcon
  filters: Facets
  initial?: string
  filterList: (list: T[], filter: string) => T[]
  /** Divide a lista em seções com título. null = lista simples. */
  sections?: (list: T[], filter: string) => CatalogSection<T>[] | null
  onClose: () => void
  children: (option: T) => ReactNode
  action: (option: T) => string
  disabled: (option: T) => boolean
  choose: (option: T) => Promise<void>
  reload: () => Promise<void>
  mode?: ReactNode
  extra?: ReactNode
  auto?: () => Promise<void>
  autoLabel?: string
  configure?: () => void
  blocked?: boolean
  footnote?: string
}) {
  const [query, search] = useState('')
  const [filter, setFilter] = useState(initial)
  const [preview, select] = useState<string>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/)
  const matches = (m: T) => words.every((w) => (m.name + ' ' + m.detail + ' ' + m.key).toLowerCase().includes(w))
  const groups = (!q && sections?.([...options], filter)) || null
  const list = q ? options.filter(matches) : groups ? groups.flatMap((g) => g.options) : filterList([...options], filter)
  const current = list.find((m) => m.key === preview) ?? list.find((m) => m.active) ?? list[0]
  const active = options.find((m) => m.active)
  const change = (key: string) => {
    setFilter(key)
    search('')
    select(undefined)
    listRef.current?.scrollTo(0, 0)
  }
  async function perform(id: string, task: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(id)
    try {
      await task()
      if (id === 'save') onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      setBusy('')
    }
  }
  const row = (m: T) => (
    <button key={m.key} title={m.detail} className="catalog-row" aria-pressed={m.key === current?.key} onClick={() => select(m.key)}>
      <div>
        <strong>{m.name}</strong>
        <small>{m.detail}</small>
      </div>
      <div>
        {m.active ? (
          <span className="catalog-on">
            <Check size={12} />
            Em uso
          </span>
        ) : m.badges?.[0] ? (
          <span>{m.badges[0]}</span>
        ) : null}
        {m.price && <small>{m.price}</small>}
      </div>
    </button>
  )
  function navigate(e: React.KeyboardEvent) {
    if (!current || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const next = list[list.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    select(next.key)
    const button = listRef.current?.querySelectorAll('button')[list.indexOf(next)]
    if (e.target instanceof HTMLButtonElement) button?.focus()
    button?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && busy !== 'save') onClose()
      }}
    >
      <div className="modal catalog" ref={bindDialog} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <div>
            <h2>
              <Icon size={19} />
              {title}
            </h2>
            <p>{subtitle}</p>
          </div>
          <button className="icon-btn" data-dialog-close aria-label="Fechar" disabled={busy === 'save'} onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        {mode}
        <div className="catalog-tools">
          <label className="catalog-search">
            <Search size={16} />
            <input
              data-initial-focus
              aria-label="Buscar modelo"
              type="search"
              value={query}
              onKeyDown={navigate}
              placeholder="Buscar por nome ou ID"
              onChange={(e) => {
                search(e.target.value)
                select(undefined)
                listRef.current?.scrollTo(0, 0)
              }}
            />
          </label>
          <Tabs options={filters} selected={q ? '' : filter} change={change} />
          <button
            className="icon-btn"
            disabled={!!busy}
            title="Atualizar catálogo"
            aria-label="Atualizar catálogo"
            onClick={() => perform('load', reload)}
          >
            <RefreshCw size={15} className={busy === 'load' ? 'spin' : ''} />
          </button>
        </div>
        {error && (
          <div role="alert" className="catalog-error">
            {error}
          </div>
        )}
        {extra}
        <div className="catalog-body">
          <div className="catalog-results">
            <div className="catalog-counter" role="status">
              <span>
                {list.length} {list.length === 1 ? 'modelo' : 'modelos'}
                {q ? ' · busca em todo o catálogo' : ''}
              </span>
              {q && (
                <button className="text-action" onClick={() => change(filter)}>
                  Limpar busca
                </button>
              )}
            </div>
            <div className="catalog-list" ref={listRef} onKeyDown={navigate}>
              {groups
                ? groups.map((g) => (
                    <section key={g.title} className="catalog-section" aria-label={g.title}>
                      <h3>
                        {g.title}
                        {g.note && <small>{g.note}</small>}
                      </h3>
                      {g.options.map(row)}
                    </section>
                  ))
                : list.map(row)}
              {!list.length && <div className="no-models">Nenhum resultado. Tente outro nome ou atualize o catálogo.</div>}
            </div>
          </div>
          {current && (
            <aside className="catalog-preview">
              <div className="catalog-data" key={current.key}>
                <div className="tag-line">{current.active ? 'Em uso' : 'Modelo selecionado'}</div>
                <h3>{current.name}</h3>
                <code>{current.detail}</code>
                {!!current.badges?.length && (
                  <div className="catalog-tags">
                    {current.badges.map((b) => (
                      <span key={b}>{b}</span>
                    ))}
                  </div>
                )}
                {children(current)}
              </div>
              <div className="catalog-apply">
                <button
                  className="btn btn--primary"
                  disabled={!!busy || blocked || disabled(current)}
                  onClick={() => perform('save', () => choose(current))}
                >
                  {busy === 'save' && <Loader2 size={14} className="spin" />}
                  {action(current)}
                </button>
              </div>
            </aside>
          )}
        </div>
        <div className="catalog-footer">
          <span title={active?.detail}>
            Em uso · <b>{active?.name ?? 'Automático'}</b>
          </span>
          {auto && (
            <button className="btn btn--sm" disabled={!!busy || blocked} onClick={() => perform('save', auto)}>
              {autoLabel ?? 'Usar automático'}
            </button>
          )}
          {configure && (
            <button className="btn btn--sm" disabled={!!busy} onClick={configure}>
              <Settings2 size={14} />
              Chave e ID manual
            </button>
          )}
          {footnote && <small>{footnote}</small>}
        </div>
      </div>
    </div>
  )
}
