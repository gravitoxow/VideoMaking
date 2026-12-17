import { Brain, Check, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../lib/store'
import { durationLabel, rateOf, useStudio, type TextModel, type VideoModel } from './api'

const money = (n: number | null | undefined, d = 2) => (n == null ? '—' : n < 0.01 && n > 0 ? '< US$ 0,01' : `US$ ${n.toFixed(d).replace('.', ',')}`)

function Badges({ list }: { list: string[] }) {
  return (
    <span className="mp-badges">
      {list.map((b) => (
        <i key={b} className={`mp-badge ${b.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
          {b === 'Top' ? '★ Top' : b === 'Novo' ? '✦ Novo' : b}
        </i>
      ))}
    </span>
  )
}

type Filter = 'rec' | 'new' | 'cheap' | 'all'

// ---------------- Vídeo ----------------
export function VideoModelPicker({ onClose, seconds, resolution }: { onClose: () => void; seconds: number; resolution: string }) {
  const { videoModels, settings, saveSettings, loadModels } = useStudio()
  const [filter, setFilter] = useState<Filter>('rec')
  const [q, setQ] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const list = useMemo(() => {
    let l = [...videoModels]
    if (filter === 'rec') l = l.filter((m) => m.badges.length > 0 || m.studioCompatible)
    if (filter === 'new') l = l.filter((m) => m.badges.includes('Novo')).concat(l.filter((m) => !m.badges.includes('Novo')).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)))
    if (filter === 'cheap') l.sort((a, b) => (rateOf(a, '480p') ?? 9) - (rateOf(b, '480p') ?? 9))
    if (filter === 'rec') l.sort((a, b) => b.badges.length - a.badges.length)
    if (q.trim()) l = videoModels.filter((m) => `${m.name} ${m.id} ${m.vendor}`.toLowerCase().includes(q.toLowerCase()))
    return l
  }, [videoModels, filter, q])
  async function pick(m: VideoModel) {
    await saveSettings({ videoModel: m.id })
    onClose()
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal mp" role="dialog" aria-label="Escolher modelo de vídeo">
        <header>
          <div>
            <h2>Qual modelo gera os vídeos?</h2>
            <p className="mp-sub">Lista ao vivo da OpenRouter. O preço mostrado é para os {seconds}s do seu curta em {resolution}. As travas de gasto valem para qualquer modelo.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="mp-bar">
          {([['rec', '★ Recomendados'], ['new', '✦ Mais novos'], ['cheap', 'Mais baratos'], ['all', 'Todos']] as [Filter, string][]).map(([k, label]) => (
            <button key={k} className={`mp-tab ${filter === k && !q ? 'on' : ''}`} onClick={() => (setFilter(k), setQ(''))}>
              {label}
            </button>
          ))}
          <label className="mp-search">
            <Search size={13} />
            <input placeholder="Buscar modelo…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button className="btn btn--sm" disabled={refreshing} onClick={async () => (setRefreshing(true), await loadModels(true), setRefreshing(false))}>
            {refreshing ? 'Atualizando…' : 'Atualizar lista'}
          </button>
        </div>
        <div className="mp-grid">
          {list.map((m) => {
            const res = m.resolutions.includes(resolution) ? resolution : m.resolutions[0] ?? resolution
            const r = rateOf(m, res)
            const total = r == null ? null : r * seconds
            const on = settings?.videoModel === m.id
            return (
              <div key={m.id} className={`mp-card ${on ? 'on' : ''} ${m.badges.includes('Top') ? 'top' : ''}`}>
                <div className="mp-card__head">
                  <div>
                    <strong>{m.name}</strong>
                    <small>{m.vendor}</small>
                  </div>
                  <Badges list={m.badges} />
                </div>
                {m.description && <p className="mp-desc">{m.description}</p>}
                <div className="mp-price">
                  <b>{money(total)}</b>
                  <span>
                    {r == null ? 'não consigo ler o preço deste modelo — não vou gerar com ele' : `para o curta inteiro · ${money(r, 3)}/s a ${res}${m.priceApprox ? ' (estimado)' : ''}`}
                  </span>
                  {r == null && m.priceRaw && <small title={Object.entries(m.priceRaw).map(([k, v]) => `${k}: ${v}`).join('\n')}>preço informado em outra unidade (passe o mouse)</small>}
                </div>
                <div className="mp-facts">
                  <span>{durationLabel(m.durations)}</span>
                  <span>{m.resolutions.join(' · ') || '—'}</span>
                </div>
                <div className="mp-caps">
                  <span className={m.frames.includes('first_frame') ? 'yes' : 'no'}>{m.frames.includes('first_frame') ? '✓' : '✕'} Quadro inicial (continuidade)</span>
                  <span className={m.refImages === 0 ? 'no' : 'yes'}>{m.refImages === 0 ? '✕ Sem referências de rosto' : m.refImages == null ? '✓ Referências (limite não informado)' : `✓ Referências (até ${m.refImages})`}</span>
                  <span className={m.audio ? 'yes' : 'no'}>{m.audio ? '✓' : '✕'} Áudio</span>
                </div>
                {!m.studioCompatible && <small className="mp-warn">Funciona, mas com menos controle de continuidade e rosto.</small>}
                <button className={`btn ${on ? '' : 'btn--primary'} btn--sm`} onClick={() => pick(m)} disabled={on}>
                  {on ? (
                    <>
                      <Check size={13} /> Em uso
                    </>
                  ) : (
                    'Usar este modelo'
                  )}
                </button>
              </div>
            )
          })}
          {!list.length && <p className="mp-sub">Nenhum modelo encontrado.</p>}
        </div>
      </div>
    </div>
  )
}

// ---------------- Texto (Diretor e Editor) ----------------
type TextField = 'directorFast' | 'directorSmart' | 'editorModel'
const ROLE: Record<TextField, 'fast' | 'smart' | 'editor'> = { directorFast: 'fast', directorSmart: 'smart', editorModel: 'editor' }
const short = (name?: string) => name?.replace(/^[^:]+:\s*/, '')

/** Escolhe o modelo de um papel de texto. Com "tabs", um único painel troca os dois papéis do Diretor. */
export function TextModelPicker({ field, tabs, title, subtitle, onClose }: { field?: TextField; tabs?: { field: TextField; label: string; hint: string }[]; title: string; subtitle: string; onClose: () => void }) {
  const { models, featured, settings, roles, saveSettings } = useStudio()
  const toast = useStore((s) => s.toast)
  const list = tabs ?? [{ field: field ?? 'editorModel', label: '', hint: '' }]
  const [tab, setTab] = useState(list[0].field)
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const [saving, setSaving] = useState(false)
  const role = ROLE[tab]
  const nameOf = (id?: string) => short(models.find((m) => m.id === id)?.name) ?? id ?? '…'
  const current = settings?.[tab] || ''
  const inUse = roles?.[role]
  const auto = roles?.auto?.[role] ?? inUse
  const replaced = roles?.replaced?.[role]
  const base = q.trim() || all ? models.filter((m) => `${m.name} ${m.id}`.toLowerCase().includes(q.toLowerCase())).slice(0, 80) : featured
  async function pick(id: string) {
    setSaving(true)
    try {
      await saveSettings({ [tab]: id } as never)
      const label = list.find((x) => x.field === tab)?.label
      toast(`${label ? `Diretor · ${label}` : title.replace(/\?$/, '')}: ${id ? nameOf(id) : `automático (${nameOf(auto)})`}`, 'success')
      if (list.length === 1) onClose()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não consegui salvar a escolha.', 'error')
    } finally {
      setSaving(false)
    }
  }
  const cost = (m: TextModel) => (3000 * m.promptPrice + 4000 * m.completionPrice) / 1e6
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal mp" role="dialog" aria-label={title}>
        <header>
          <div>
            <h2>{title}</h2>
            <p className="mp-sub">{subtitle}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        {list.length > 1 && (
          <div className="mp-roles" role="tablist" aria-label="Função do Diretor">
            {list.map((x) => (
              <button key={x.field} role="tab" aria-selected={tab === x.field} className={`mp-role ${tab === x.field ? 'on' : ''}`} onClick={() => (setTab(x.field), setQ(''), setAll(false))}>
                <b>{x.label}</b>
                <span>{x.hint}</span>
                <small>Em uso: {nameOf(roles?.[ROLE[x.field]])}</small>
              </button>
            ))}
          </div>
        )}
        {replaced && (
          <div className="st-notice warn">
            O modelo que estava salvo aqui (<b>{replaced}</b>) não é um modelo de texto disponível (pode ser um modelo de vídeo ou ter saído da OpenRouter). O app passou a usar o automático (<b>{nameOf(inUse)}</b>). Escolha outro abaixo se quiser.
          </div>
        )}
        <div className="mp-bar">
          <button className={`mp-tab ${!current ? 'on' : ''}`} disabled={saving} onClick={() => pick('')}>
            Automático ({nameOf(auto)})
          </button>
          <label className="mp-search">
            <Search size={13} />
            <input placeholder="Buscar em todos os modelos de texto…" value={q} onChange={(e) => (setQ(e.target.value), setAll(true))} />
          </label>
          {all && !q && (
            <button className="btn btn--sm" onClick={() => setAll(false)}>
              Só os destaques
            </button>
          )}
          {!all && (
            <button className="btn btn--sm" onClick={() => setAll(true)}>
              Ver todos
            </button>
          )}
        </div>
        <div className="mp-grid">
          {base.map((m) => {
            const on = (current || inUse) === m.id
            return (
              <div key={m.id} className={`mp-card ${on ? 'on' : ''} ${m.badges?.includes('Top') ? 'top' : ''}`}>
                <div className="mp-card__head">
                  <div>
                    <strong>{m.name}</strong>
                    <small>{m.id}</small>
                  </div>
                  <Badges list={m.badges ?? []} />
                </div>
                {m.note && <p className="mp-desc">{m.note}</p>}
                <div className="mp-price">
                  <b>≈ {money(cost(m), 3)}</b>
                  <span>por chamada típica (roteiro)</span>
                </div>
                <button className={`btn ${current === m.id ? '' : 'btn--primary'} btn--sm`} disabled={saving || current === m.id} onClick={() => pick(m.id)}>
                  {current === m.id ? (
                    <>
                      <Check size={13} /> Em uso
                    </>
                  ) : on ? (
                    'Em uso (automático) · fixar'
                  ) : (
                    'Usar este modelo'
                  )}
                </button>
              </div>
            )
          })}
          {!base.length && <p className="mp-sub">{models.length ? 'Nenhum modelo encontrado.' : 'Não consegui listar os modelos da OpenRouter. Confira a chave e a internet.'}</p>}
        </div>
      </div>
    </div>
  )
}

const DIRECTOR_TABS: { field: TextField; label: string; hint: string }[] = [
  { field: 'directorSmart', label: 'Roteiro, personagens e planos', hint: 'Onde a qualidade pesa mais (inclui gerar os planos/shots).' },
  { field: 'directorFast', label: 'Ideias, revisões e YouTube', hint: 'Tarefas rápidas; um modelo barato basta.' },
]

export function DirectorPicker({ onClose }: { onClose: () => void }) {
  return createPortal(
    <TextModelPicker
      title="Qual modelo é o Diretor?"
      subtitle="O Diretor tem duas funções. Escolha a função e depois o modelo. Só aparecem modelos que respondem em texto."
      tabs={DIRECTOR_TABS}
      onClose={onClose}
    />,
    document.body,
  )
}

/** Botão que mostra o Diretor em uso e abre o seletor. Fica visível também no modo simples. */
export function DirectorButton({ className = 'btn btn--sm', label }: { className?: string; label?: string }) {
  const { models, roles } = useStudio()
  const [open, setOpen] = useState(false)
  const name = short(models.find((m) => m.id === roles?.smart)?.name) ?? roles?.smart?.split('/').pop() ?? '…'
  const warn = !!(roles?.replaced?.smart || roles?.replaced?.fast)
  return (
    <>
      <button type="button" className={`${className} ${warn ? 'warn' : ''}`} onClick={() => setOpen(true)} data-tip="Trocar o modelo do Diretor">
        <Brain size={14} /> {label ?? <>Diretor: <b>{name}</b></>}
      </button>
      {open && <DirectorPicker onClose={() => setOpen(false)} />}
    </>
  )
}
