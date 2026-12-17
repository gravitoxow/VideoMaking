import { Check, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { call, durationLabel, rateOf, useStudio, type TextModel, type VideoModel } from './api'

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
    if (filter === 'new')
      l = l.filter((m) => m.badges.includes('Novo')).concat(l.filter((m) => !m.badges.includes('Novo')).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)))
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
            <p className="mp-sub">
              Lista ao vivo da OpenRouter. O preço mostrado é para os {seconds}s do seu curta em {resolution}. As travas de gasto valem para qualquer modelo.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="mp-bar">
          {(
            [
              ['rec', '★ Recomendados'],
              ['new', '✦ Mais novos'],
              ['cheap', 'Mais baratos'],
              ['all', 'Todos'],
            ] as [Filter, string][]
          ).map(([k, label]) => (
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
            const res = m.resolutions.includes(resolution) ? resolution : (m.resolutions[0] ?? resolution)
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
                    {r == null
                      ? 'não consigo ler o preço deste modelo — não vou gerar com ele'
                      : `para o curta inteiro · ${money(r, 3)}/s a ${res}${m.priceApprox ? ' (estimado)' : ''}`}
                  </span>
                  {r == null && m.priceRaw && (
                    <small
                      title={Object.entries(m.priceRaw)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join('\n')}
                    >
                      preço informado em outra unidade (passe o mouse)
                    </small>
                  )}
                </div>
                <div className="mp-facts">
                  <span>{durationLabel(m.durations)}</span>
                  <span>{m.resolutions.join(' · ') || '—'}</span>
                </div>
                <div className="mp-caps">
                  <span className={m.frames.includes('first_frame') ? 'yes' : 'no'}>
                    {m.frames.includes('first_frame') ? '✓' : '✕'} Quadro inicial (continuidade)
                  </span>
                  <span className={m.refImages === 0 ? 'no' : 'yes'}>
                    {m.refImages === 0
                      ? '✕ Sem referências de rosto'
                      : m.refImages == null
                        ? '✓ Referências (limite não informado)'
                        : `✓ Referências (até ${m.refImages})`}
                  </span>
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
export function TextModelPicker({
  field,
  title,
  subtitle,
  onClose,
}: {
  field: 'directorFast' | 'directorSmart' | 'editorModel'
  title: string
  subtitle: string
  onClose: () => void
}) {
  const { models, featured, settings, roles, saveSettings } = useStudio()
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const current = settings?.[field] || ''
  const auto = field === 'directorFast' ? roles?.fast : field === 'directorSmart' ? roles?.smart : roles?.editor
  const base = q.trim() || all ? models.filter((m) => `${m.name} ${m.id}`.toLowerCase().includes(q.toLowerCase())).slice(0, 80) : featured
  async function pick(id: string) {
    await saveSettings({ [field]: id } as never)
    onClose()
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
        <div className="mp-bar">
          <button className={`mp-tab ${!current ? 'on' : ''}`} onClick={() => pick('')}>
            Automático ({models.find((m) => m.id === auto)?.name ?? auto ?? '…'})
          </button>
          <label className="mp-search">
            <Search size={13} />
            <input placeholder="Buscar em todos os modelos…" value={q} onChange={(e) => (setQ(e.target.value), setAll(true))} />
          </label>
          {all && !q && (
            <button className="btn btn--sm" onClick={() => setAll(false)}>
              Só os destaques
            </button>
          )}
        </div>
        <div className="mp-grid">
          {base.map((m) => (
            <div key={m.id} className={`mp-card ${current === m.id ? 'on' : ''} ${m.badges?.includes('Top') ? 'top' : ''}`}>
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
              <button className={`btn ${current === m.id ? '' : 'btn--primary'} btn--sm`} disabled={current === m.id} onClick={() => pick(m.id)}>
                {current === m.id ? 'Em uso' : 'Usar este modelo'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function ImageModelPicker({ initialFrame, onClose, configure }: { initialFrame: boolean; onClose: () => void; configure: () => void }) {
  const { settings, imageModels, hasGeminiKey, refresh, saveSettings, busy, project } = useStudio()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const [frame, setFrame] = useState(initialFrame)
  const [cost, setCost] = useState(String(settings?.frameProvider ? settings.frameCostUsd : (settings?.imageCostUsd ?? 0.04)))
  const [loading, setLoading] = useState(false)
  async function reload() {
    setLoading(true)
    try {
      const result = await call<{ images: typeof imageModels }>('GET', '/image-models')
      useStudio.setState({ imageModels: result.images })
      setError('')
    } catch {
      setError('Falha ao atualizar. Mostrando a última lista disponível.')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void reload()
  }, [])
  const separate = frame && settings?.frameProvider
  const active = (separate ? settings?.frameProvider : settings?.imageProvider) === 'gemini'
  const current = separate ? settings?.frameModel : active ? settings?.imageModelGemini : settings?.imageModelOpenrouter
  const cards = imageModels.map((m) => ({ ...m, google: false, references: m.references as boolean | undefined }))
  if (settings) {
    if (!cards.some((m) => m.id === settings.imageModelOpenrouter))
      cards.push({ id: settings.imageModelOpenrouter, name: settings.imageModelOpenrouter, google: false, created: 0, references: undefined })
    if (settings.frameProvider === 'openrouter' && !cards.some((m) => m.id === settings.frameModel))
      cards.push({ id: settings.frameModel, name: settings.frameModel, google: false, created: 0, references: undefined })
    for (const id of new Set([settings.imageModelGemini, 'gemini-2.5-flash-image', ...(settings.frameProvider === 'gemini' ? [settings.frameModel] : [])])) {
      cards.push({ id, name: id, google: true, created: 0, references: id === 'gemini-2.5-flash-image' ? true : undefined })
    }
  }
  const selected = (m: (typeof cards)[number]) => m.google === active && m.id === current
  const list = cards
    .filter(
      (m) =>
        (filter === 'all' || (filter === 'refs' ? m.references : filter === 'google' ? m.google : !m.google)) &&
        (m.name + ' ' + m.id).toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => Number(selected(b)) - Number(selected(a)) || b.created - a.created)
  async function choose(m?: (typeof cards)[number]) {
    setWaiting(true)
    try {
      await saveSettings(
        !m
          ? { frameProvider: '', frameModel: '' }
          : frame
            ? { frameProvider: m.google ? 'gemini' : 'openrouter', frameModel: m.id, frameCostUsd: Number(cost) }
            : m.google
              ? { imageProvider: 'gemini', imageModelGemini: m.id }
              : { imageProvider: 'openrouter', imageModelOpenrouter: m.id },
      )
      await refresh()
      onClose()
    } catch {
      setError('Não foi possível salvar o modelo. Tente novamente.')
    } finally {
      setWaiting(false)
    }
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && !waiting && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && !waiting && onClose()}
    >
      <div className="modal mp" role="dialog" aria-modal="true" aria-label="Escolher modelo de imagem">
        <header>
          <div>
            <h2>Modelos de imagem</h2>
            <div className="mp-bar">
              <button className={'mp-tab ' + (!frame ? 'on' : '')} onClick={() => setFrame(false)}>
                Elementos da Bíblia
              </button>
              <button className={'mp-tab ' + (frame ? 'on' : '')} onClick={() => setFrame(true)}>
                Quadros iniciais
              </button>
              {frame && (
                <button className="btn btn--sm" disabled={!separate || waiting || !!busy || !!project?.busy} onClick={() => choose()}>
                  {separate ? 'Usar o mesmo dos elementos' : 'Seguindo os elementos'}
                </button>
              )}
            </div>
            <p className="mp-sub">Para ajustar imagens e combinar personagens nos quadros iniciais, escolha um modelo com referências.</p>
            {frame ? (
              <label>
                Estimativa por quadro (US$){' '}
                <input type="number" min="0.01" max="2" step="0.01" style={{ width: 90 }} value={cost} onChange={(e) => setCost(e.target.value)} /> · selecione
                o modelo para salvar
              </label>
            ) : (
              <p className="mp-sub">
                Estimativa configurada · {money(settings?.imageCostUsd)} por imagem. Trocar de modelo mantém essa estimativa e as imagens prontas.
              </p>
            )}
          </div>
          <button className="icon-btn" aria-label="Fechar" disabled={waiting} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="mp-bar">
          {Object.entries({ all: 'Todos', refs: 'Com referências', router: 'OpenRouter', google: 'Google AI Studio' }).map(([key, label]) => (
            <button key={key} className={'mp-tab ' + (filter === key ? 'on' : '')} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
          <label className="mp-search">
            <Search size={13} />
            <input autoFocus placeholder="Buscar modelo…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button className="btn btn--sm" disabled={waiting || loading} onClick={reload}>
            {loading || waiting ? 'Aguarde…' : 'Atualizar lista'}
          </button>
          <button className="btn btn--sm" onClick={configure}>
            Chave, custo e ID manual
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!imageModels.length && <p className="mp-sub">Catálogo da OpenRouter indisponível. Exibindo opções locais.</p>}
        <div className="mp-grid">
          {!list.length && <p>Nenhum modelo encontrado. Tente outro nome ou filtro.</p>}
          {list.map((m) => (
            <div key={String(m.google) + m.id} className={'mp-card ' + (selected(m) ? 'on' : '')}>
              <div className="mp-card__head">
                <div>
                  <strong>{m.name}</strong>
                  <small>
                    {m.google ? 'Google AI Studio' : 'OpenRouter'} · {m.id}
                  </small>
                </div>
              </div>
              <div className="mp-caps">
                <span className={m.references ? 'yes' : 'no'}>
                  {m.references ? '✓ Aceita referências' : m.references === false ? 'Somente texto como entrada' : 'Referências não confirmadas'}
                </span>
              </div>
              {m.google && !hasGeminiKey ? (
                <button className="btn btn--sm" onClick={configure}>
                  Configurar chave Google
                </button>
              ) : (
                <button
                  disabled={
                    (selected(m) && (!frame || (!!separate && Number(cost) === settings?.frameCostUsd))) ||
                    (frame && (m.references === false || !(Number(cost) >= 0.01 && Number(cost) <= 2))) ||
                    waiting ||
                    !!busy ||
                    !!project?.busy
                  }
                  className={'btn btn--sm ' + (selected(m) ? '' : 'btn--primary')}
                  onClick={() => choose(m)}
                >
                  {frame && m.references === false ? (
                    'Sem suporte a referências'
                  ) : frame && selected(m) && (!separate || Number(cost) !== settings?.frameCostUsd) ? (
                    'Salvar para quadros'
                  ) : selected(m) ? (
                    <>
                      <Check size={13} /> Em uso
                    </>
                  ) : (
                    'Usar modelo'
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
