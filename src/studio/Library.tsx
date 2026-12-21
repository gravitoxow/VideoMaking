import {
  Archive,
  ArrowRight,
  CheckCheck,
  ChevronRight,
  Clock3,
  Clapperboard,
  FilePlus2,
  FolderOpen,
  Grid2X2,
  HardDrive,
  List,
  Monitor,
  Plus,
  Search,
  Settings2,
  Smartphone,
  Trash2,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { formatDate } from '../lib/hooks'
import { call, useStudio, type ProjectSummary } from './api'
import { usd, Notice, Spin } from './ui'
import './library.css'

const starts = [
  {
    title: 'A última transmissão',
    tone: 'Ficção científica',
    targetSeconds: 30,
    text: 'Sozinha em um planeta distante, uma exploradora encontra um rádio entre as rochas. Do outro lado, sua própria voz avisa que o sol vai desaparecer.',
  },
  {
    title: 'Depois da meia-noite',
    tone: 'Suspense',
    targetSeconds: 45,
    text: 'Uma detetive atravessa São Paulo no último trem da noite. No reflexo da janela, um passageiro do vagão vazio tenta lhe entregar um bilhete.',
  },
  {
    title: 'Lume',
    tone: 'Animação',
    targetSeconds: 15,
    text: 'Uma raposinha de cachecol amarelo segue um vagalume pela floresta. Quando ele se apaga, ela descobre uma clareira inteira iluminada.',
  },
  {
    title: 'Estrada de volta',
    tone: 'Drama',
    targetSeconds: 60,
    text: 'Uma viajante refaz a última viagem que fez com o pai. No porta-luvas do carro antigo, uma fita cassete guarda a despedida que ela nunca ouviu.',
  },
]
const fresh = { title: '', text: '', tone: '', targetSeconds: 30 }
const tones = ['Suspense', 'Drama', 'Ficção científica', 'Terror', 'Comédia', 'Aventura', 'Romance', 'Fantasia', 'Animação', 'Documental']
const filters = [
  ['recent', 'Todos os projetos', FolderOpen],
  ['progress', 'Em produção', Clock3],
  ['done', 'Finalizados', CheckCheck],
] as const

function RailItem({
  icon: Icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: LucideIcon
  label: string
  count?: number
  active?: boolean
  onClick: () => void
}) {
  return (
    <button className="rail-item" aria-current={active ? 'page' : undefined} onClick={onClick}>
      <Icon size={17} />
      <span>{label}</span>
      {count != null && <small>{count}</small>}
    </button>
  )
}

export function Library({
  list,
  reload,
  error,
  settings,
}: {
  list: ProjectSummary[] | null
  reload: () => void
  error: string
  settings: () => void
}) {
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('recent')
  const [search, setSearch] = useState('')
  const [sorted, setSorted] = useState('recent')
  const [lines, setLines] = useState(localStorage.getItem('vm-library') === 'list')
  const [compose, setCompose] = useState(false)
  const [chosen, choose] = useState<number | null>(null)
  const [draft, write] = useState(fresh)
  const [aspect, setAspect] = useState('16:9')
  const [voiceover, setVoiceover] = useState(false)
  const [working, setWorking] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  const toast = useStore((s) => s.toast)
  const dialog = useStore((s) => s.dialog)
  const projects = list ?? []
  const filtered = projects.filter(
    (x) => (filter === 'recent' || !!x.finished === (filter === 'done')) && x.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  if (sorted === 'name') filtered.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
  const done = projects.filter((x) => x.finished).length
  const composing = compose || (!projects.length && list !== null && !error)
  const show = async (i: number | null) => {
    const base = chosen == null ? fresh : starts[chosen]
    const dirty = draft.title !== base.title || draft.text !== base.text || draft.targetSeconds !== base.targetSeconds || aspect !== '16:9'
    if (
      i != null &&
      dirty &&
      !(await dialog({
        title: 'Usar esta ideia?',
        message: 'O título, a premissa e o formato que você editou serão substituídos. Nenhum projeto salvo será alterado.',
        confirmLabel: 'Usar ideia',
      }))
    )
      return
    setCompose(true)
    if (i != null) {
      write(starts[i])
      choose(i)
      setAspect('16:9')
    }
    requestAnimationFrame(() => {
      title.current?.closest('form')?.scrollIntoView({ block: 'nearest' })
      title.current?.focus({ preventScroll: true })
      title.current?.select()
    })
  }
  async function visit(id?: string, produce = false) {
    if (working) return
    setWorking(true)
    try {
      const project = id
        ? await call('GET', '/projects/' + id)
        : await call('POST', '/projects', {
            title: draft.title.trim() || 'Novo curta',
            idea: { text: draft.text.trim(), tone: draft.tone, aspect, voiceover, targetSeconds: draft.targetSeconds },
          })
      if (produce) useStudio.setState({ offer: true })
      await useStudio.getState().open(project.id, project)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não foi possível abrir o projeto.', 'error')
      setWorking(false)
      reload()
    }
  }
  async function remove(x: ProjectSummary) {
    if (
      !(await dialog({
        title: 'Excluir “' + x.title + '”?',
        message: 'O roteiro e todos os arquivos deste projeto serão apagados do computador. Essa ação é permanente.',
        danger: true,
        confirmLabel: 'Excluir projeto',
      }))
    )
      return
    setWorking(true)
    try {
      const result = await call<{ cleanupPending?: boolean }>('DELETE', '/projects/' + x.id)
      reload()
      toast(result.cleanupPending ? 'Projeto removido. Feche os arquivos em uso e reabra a biblioteca para concluir a limpeza.' : 'Projeto excluído.')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não foi possível excluir o projeto.', 'error')
    } finally {
      setWorking(false)
    }
  }
  return (
    <>
      <aside className="rail library-rail">
        <nav className="rail-nav" aria-label="Biblioteca">
          <h2 className="kicker">Biblioteca</h2>
          {filters.map(([id, label, Icon]) => (
            <RailItem
              key={id}
              icon={Icon}
              label={label}
              count={id === 'recent' ? projects.length : id === 'done' ? done : projects.length - done}
              active={filter === id}
              onClick={() => {
                setFilter(id)
                setSearch('')
                setCompose(false)
              }}
            />
          ))}
        </nav>
        <div className="rail-foot">
          <RailItem icon={Settings2} label="Ajustes do Estúdio" onClick={settings} />
          <div className="local-info">
            <HardDrive size={14} /> Projetos locais
          </div>
        </div>
      </aside>
      <main className="library" aria-label="Projetos">
        <div className="library-inner">
          <header className="library-head">
            <h1>{filter === 'recent' ? 'Meus projetos' : filters.find((x) => x[0] === filter)?.[1]}</h1>
            {!composing && (
              <button className="btn btn--primary" onClick={() => show(null)}>
                <Plus size={16} /> Novo curta
              </button>
            )}
          </header>
          {error && (
            <Notice tone="bad">
              <div className="st-banner">
                {error}
                <button className="btn" onClick={reload}>
                  Tentar de novo
                </button>
              </div>
            </Notice>
          )}
          {list === null && !error && (
            <p role="status">
              <Spin on /> Carregando projetos…
            </p>
          )}
          {composing && (
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault()
                void visit()
              }}
            >
              <div className="composer-head">
                <FilePlus2 size={18} /> Novo curta
                <span className="muted">Criar não gasta créditos</span>
                {projects.length > 0 && (
                  <button className="icon-btn" type="button" aria-label="Fechar criação" onClick={() => setCompose(false)}>
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="composer-fields">
                <div className="composer-text">
                  <label className="st-field">
                    <span>Nome do projeto</span>
                    <input
                      ref={title}
                      placeholder="Novo curta"
                      maxLength={120}
                      value={draft.title}
                      onChange={(e) => write({ ...draft, title: e.target.value })}
                    />
                  </label>
                  <label className="st-field">
                    <span>
                      Sua ideia <em>uma frase já basta</em>
                    </span>
                    <textarea
                      rows={3}
                      maxLength={8000}
                      value={draft.text}
                      onChange={(e) => write({ ...draft, text: e.target.value })}
                      placeholder="Quem é o personagem, o que ele quer e o que atrapalha?"
                    />
                  </label>
                </div>
                <div className="composer-options">
                  <div className="st-field">
                    <span>Formato</span>
                    <div className="format-switch">
                      {['16:9', '9:16'].map((v, i) => (
                        <button type="button" key={v} onClick={() => setAspect(v)} aria-pressed={v === aspect}>
                          {i ? <Smartphone size={16} /> : <Monitor size={17} />}
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="st-field">
                    <span>Duração prevista</span>
                    <select value={draft.targetSeconds} onChange={(e) => write({ ...draft, targetSeconds: Number(e.target.value) })}>
                      {[10, 15, 30, 45, 60, 90, 120, 180, 300, 600].map((t) => (
                        <option key={t} value={t}>
                          {t >= 60 ? (t / 60).toLocaleString('pt-BR') + ' min' : t + ' segundos'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="st-field">
                    <span>Gênero ou tom</span>
                    <input list="vm-tones" maxLength={120} value={draft.tone} placeholder="Livre" onChange={(e) => write({ ...draft, tone: e.target.value })} />
                    <datalist id="vm-tones">
                      {tones.map((t) => (
                        <option key={t} value={t} />
                      ))}
                    </datalist>
                  </label>
                  <label className="st-check">
                    <input type="checkbox" checked={voiceover} onChange={(e) => setVoiceover(e.target.checked)} /> Com narrador
                  </label>
                </div>
              </div>
              <div className="composer-foot">
                <small>
                  {draft.text.trim()
                    ? 'Você vê o preço e aprova o limite antes de qualquer gasto.'
                    : 'Escreva a ideia para o Estúdio produzir por você, ou crie um projeto vazio.'}
                </small>
                <button type="submit" className="btn" disabled={working}>
                  <Spin on={working} /> Criar projeto <ArrowRight size={16} />
                </button>
                <button type="button" className="btn btn--primary" disabled={working || !draft.text.trim()} onClick={() => visit(undefined, true)}>
                  <Wand2 size={16} /> Produzir curta completo
                </button>
              </div>
            </form>
          )}
          {projects.length > 0 && (
            <>
              <div className="library-tools">
                <label>
                  <Search size={15} />
                  <input
                    type="search"
                    aria-label="Buscar projeto"
                    placeholder="Buscar projeto"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <select aria-label="Ordenar projetos" value={sorted} onChange={(e) => setSorted(e.target.value)}>
                  <option value="recent">Mais recentes</option>
                  <option value="name">Nome (A–Z)</option>
                </select>
                {[Grid2X2, List].map((Icon, i) => (
                  <button
                    key={i}
                    aria-label={i ? 'Exibir em lista' : 'Exibir em grade'}
                    aria-pressed={lines === !!i}
                    className="icon-btn"
                    onClick={() => {
                      setLines(!!i)
                      localStorage.setItem('vm-library', i ? 'list' : 'grid')
                    }}
                  >
                    <Icon size={16} />
                  </button>
                ))}
              </div>
              {!filtered.length && (
                <p className="library-empty">
                  <Archive size={22} /> {search ? 'Nenhum resultado para essa busca.' : 'Nenhum projeto nesta categoria.'}
                </p>
              )}
              <div className={'project-list ' + (lines ? 'as-rows' : '')}>
                {filtered.map((x) => (
                  <article className="project-tile" key={x.id}>
                    <button className="project-open" onClick={() => visit(x.id)} disabled={working}>
                      <div className="project-art">
                        {x.cover ? (
                          <img
                            loading="lazy"
                            alt=""
                            src={'/local-api/studio/projects/' + x.id + '/file?p=' + encodeURIComponent(x.cover) + '&v=' + x.updatedAt}
                          />
                        ) : (
                          <Clapperboard size={36} />
                        )}
                        <small>
                          {x.aspect} · {x.seconds}s
                        </small>
                      </div>
                      <div className="project-title">
                        <strong>{x.title}</strong>
                        <small>{formatDate(x.updatedAt)}</small>
                      </div>
                      <div className="project-data">
                        <small>
                          {x.runState === 'running'
                            ? 'Gerando…'
                            : x.finished
                              ? 'Montado'
                              : x.shots
                                ? x.done + ' / ' + x.shots + ' vídeos'
                                : 'Planejamento'}
                        </small>
                        <span>{usd(x.spent)}</span>
                      </div>
                    </button>
                    <button
                      className="icon-btn danger"
                      title="Excluir projeto"
                      aria-label={'Excluir ' + x.title}
                      disabled={working || x.runState === 'running'}
                      onClick={() => remove(x)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
          {(filter === 'recent' || composing) && !search && (
            <section className="starters">
              <div className="starters-title">
                <h2>Ideias para começar</h2>
                <span>Selecione para editar a premissa</span>
              </div>
              <div className="starter-grid">
                {starts.map((s, i) => (
                  <button key={s.title} className="starter" aria-pressed={chosen === i && composing} onClick={() => show(i)}>
                    <div className={'still still-' + i}>
                      <span>{s.targetSeconds}s</span>
                    </div>
                    <div className="starter-description">
                      <div>
                        <strong>{s.title}</strong>
                        <small>{s.tone}</small>
                      </div>
                      <ChevronRight size={16} />
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </>
  )
}
