import { bindDialog } from '../lib/dialog'
import { useStudio, call, downloadUrl, fileUrl as studioUrl, type ProjectSummary } from '../studio/api'
import { FolderOpen, Bot, Clapperboard, Copy, Download, Film, Play, PlusSquare, Search, Sparkles, Terminal, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate, formatUsd, useMediaUrl } from '../lib/hooks'
import { fetchExternal, fileUrl, finishVideo, type ExternalVideo } from '../lib/localApi'
import { getModel, useStore } from '../lib/store'
import type { HistoryItem } from '../lib/types'

/** Um vídeo da galeria, já num formato único (venha do canvas, do Claude ou da CLI). */
interface Card {
  key: string
  src: string
  prompt: string
  title?: string
  request?: string
  model: string
  duration?: number
  resolution?: string
  aspect?: string
  cost?: number
  createdAt: number
  poster?: string
  onProject?: () => void
  source: 'studio' | 'canvas' | 'claude' | 'cli' | 'finish'
  downloadHref: string
  downloadName: string
  onCanvas?: () => void
  onGenerate?: () => void
  onRemove?: () => void
}

type Sort = 'recent' | 'old' | 'cost'
const SOURCE_LABEL = { studio: 'Estúdio', canvas: 'Canvas', claude: 'IA', cli: 'CLI', finish: 'Acabamento' } as const

function useCopy() {
  const toast = useStore((s) => s.toast)
  return (text: string) => {
    navigator.clipboard.writeText(text)
    toast('Prompt copiado.', 'success')
  }
}

/** Cria uma cópia do vídeo com o acabamento de cinema. Local, sem custo, e o original fica como está. */
function FinishButton({ c }: { c: Card }) {
  const [busy, setBusy] = useState(false)
  async function finish() {
    const st = useStore.getState()
    setBusy(true)
    st.toast('Aplicando o acabamento de cinema. Um vídeo de 10 s leva perto de meio minuto.', 'info')
    try {
      const r = await finishVideo(c.src, c.title || c.prompt || 'video')
      useStore.getState().markExternalSeen([r.id])
      useStore.getState().setGalleryTab('claude')
      st.toast('Acabamento pronto. A cópia é o primeiro vídeo desta aba.', 'success')
    } catch (e) {
      st.toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const label = busy ? 'Aplicando o acabamento…' : 'Acabamento de cinema (cria uma cópia, sem custo)'
  return (
    <button className="icon-btn" title={label} aria-label={label} disabled={busy} aria-busy={busy} onClick={() => void finish()}>
      <Sparkles size={14} />
    </button>
  )
}

function Actions({ c, size = 'sm' }: { c: Card; size?: 'sm' | 'md' }) {
  const copy = useCopy()
  return (
    <div className="vcard__actions">
      <a className={`btn btn--soft ${size === 'sm' ? 'btn--sm' : ''}`} href={c.downloadHref} download={c.downloadName} title="Baixar o MP4">
        <Download size={13} /> Baixar
      </a>
      <span className="vcard__icons">
        {c.onProject && (
          <button className="btn btn--sm" onClick={c.onProject}>
            <FolderOpen size={14} />
            Abrir projeto
          </button>
        )}
        {c.prompt && (
          <button className="icon-btn" title="Copiar prompt" aria-label="Copiar prompt" onClick={() => copy(c.prompt)}>
            <Copy size={14} />
          </button>
        )}
        {c.onGenerate && (
          <button
            className="icon-btn"
            title="Abrir no canvas como geração (dá para estender/editar)"
            aria-label="Abrir no canvas como geração"
            onClick={c.onGenerate}
          >
            <Clapperboard size={14} />
          </button>
        )}
        {c.onCanvas && (
          <button className="icon-btn" title="Adicionar ao canvas como vídeo de referência" aria-label="Adicionar ao canvas" onClick={c.onCanvas}>
            <PlusSquare size={14} />
          </button>
        )}
        {(c.source === 'canvas' || c.source === 'claude' || c.source === 'cli') && <FinishButton c={c} />}
        {c.onRemove && (
          <button className="icon-btn danger" title="Remover do histórico" aria-label="Remover do histórico" onClick={c.onRemove}>
            <Trash2 size={14} />
          </button>
        )}
      </span>
    </div>
  )
}

function Meta({ c }: { c: Card }) {
  return (
    <div className="vcard__meta">
      <span className={`src-pill src-pill--${c.source}`}>{SOURCE_LABEL[c.source]}</span>
      <span>{c.model}</span>
      {c.duration != null && <span>{c.duration}s</span>}
      {c.resolution && <span>{c.resolution}</span>}
      {c.aspect && <span>{c.aspect}</span>}
      {c.cost != null && <span className="vcard__cost">{formatUsd(c.cost)}</span>}
    </div>
  )
}

function VideoCard({ c, onOpen }: { c: Card; onOpen: (c: Card) => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  return (
    <article className="vcard">
      <button
        className="vcard__thumb"
        onClick={() => onOpen(c)}
        onMouseEnter={() => ref.current?.play().catch(() => {})}
        onMouseLeave={() => {
          if (ref.current) {
            ref.current.pause()
            ref.current.currentTime = 0
          }
        }}
        aria-label={`Abrir vídeo: ${c.title || c.prompt.slice(0, 60) || 'sem prompt'}`}
      >
        <video ref={ref} src={`${c.src}#t=0.1`} muted loop playsInline poster={c.poster || undefined} preload={c.poster ? 'none' : 'metadata'} />
        <span className="vcard__play">
          <Play size={18} />
        </span>
        {c.duration != null && <span className="vcard__dur">{c.duration}s</span>}
      </button>
      <div className="vcard__body">
        <p className="vcard__prompt" title={c.prompt}>
          {c.title || c.prompt || <em>sem prompt</em>}
        </p>
        <Meta c={c} />
        <time className="vcard__date">{formatDate(c.createdAt)}</time>
        <Actions c={c} />
      </div>
    </article>
  )
}

/** Cartão de vídeo gerado no canvas (precisa resolver o arquivo no IndexedDB). */
function HistoryCard({ h, onOpen, onAddToCanvas }: { h: HistoryItem; onOpen: (c: Card) => void; onAddToCanvas: (h: HistoryItem) => void }) {
  const url = useMediaUrl(h.mediaId)
  const remove = useStore((s) => s.removeHistory)
  const m = getModel(h.modelId)
  if (!url) {
    return (
      <article className="vcard vcard--missing">
        <div className="vcard__thumb vcard__thumb--empty">
          <Film size={22} />
          <span>vídeo indisponível</span>
        </div>
      </article>
    )
  }
  const c: Card = {
    key: h.id,
    src: url,
    prompt: h.prompt,
    model: m.name,
    duration: h.params.duration,
    resolution: h.params.resolution,
    aspect: h.params.aspectRatio,
    cost: h.cost,
    createdAt: h.createdAt,
    source: 'canvas',
    downloadHref: url,
    downloadName: `${h.jobId}.mp4`,
    onCanvas: () => onAddToCanvas(h),
    onRemove: async () => {
      const ok = await useStore.getState().dialog({
        title: 'Remover este vídeo da galeria?',
        message:
          'O arquivo é apagado do app para liberar espaço (a não ser que algum nó do canvas ainda use). Baixe antes se quiser guardar uma cópia.',
        confirmLabel: 'Remover',
        danger: true,
      })
      if (ok) remove(h.id)
    },
  }
  return <VideoCard c={c} onOpen={onOpen} />
}

function Lightbox({ c, onClose }: { c: Card; onClose: () => void }) {
  return (
    <div className="lightbox" onMouseDown={onClose}>
      <div className="lightbox__box" onMouseDown={(e) => e.stopPropagation()} ref={bindDialog} role="dialog" aria-modal="true" aria-label="Vídeo">
        <div className="lightbox__video">
          <video src={c.src} controls autoPlay loop playsInline />
        </div>
        <aside className="lightbox__side">
          <header>
            <h3>{c.title || 'Vídeo'}</h3>
            <button className="icon-btn" onClick={onClose} data-dialog-close aria-label="Fechar">
              <X size={16} />
            </button>
          </header>
          <Meta c={c} />
          <time className="vcard__date">{formatDate(c.createdAt)}</time>
          {c.request && (
            <>
              <span className="field__label">Pedido original</span>
              <p className="lightbox__text lightbox__req">“{c.request}”</p>
            </>
          )}
          {!c.onProject && (
            <>
              <span className="field__label">Prompt usado</span>
              <pre className="lightbox__text lightbox__prompt">{c.prompt || 'sem prompt'}</pre>
            </>
          )}
          <Actions c={c} size="md" />
        </aside>
      </div>
    </div>
  )
}

export function Gallery({
  onAddToCanvas,
  onOpenExternal,
}: {
  onAddToCanvas: (h: HistoryItem) => void
  onOpenExternal: (v: ExternalVideo, asGenerate: boolean) => void
}) {
  const open = useStore((s) => s.galleryOpen)
  const setOpen = useStore((s) => s.setGalleryOpen)
  const tab = useStore((s) => s.galleryTab)
  const setTab = useStore((s) => s.setGalleryTab)
  const history = useStore((s) => s.history)
  const unseen = useStore((s) => s.externalUnseen)
  const [external, setExternal] = useState<ExternalVideo[] | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [source, setSource] = useState<'all' | 'claude' | 'cli'>('all')
  const [view, setView] = useState<Card | null>(null)

  // busca vídeos da CLI/Claude: a cada 4s com a galeria aberta, a cada 10s fechada
  useEffect(() => {
    let alive = true
    const tick = async () => {
      const list = await fetchExternal()
      if (!alive || !list) return
      setExternal(list)
      const st = useStore.getState()
      const seen = new Set(st.externalSeen)
      const fresh = list.filter((v) => !seen.has(v.id))
      if (st.externalSeen.length === 0 && fresh.length && !st.galleryOpen) {
        // primeira vez: marca tudo como visto sem notificar
        st.markExternalSeen(list.map((v) => v.id))
        return
      }
      if (st.galleryOpen && st.galleryTab === 'claude') {
        if (fresh.length) st.markExternalSeen(fresh.map((v) => v.id))
        st.setExternalUnseen(0)
      } else {
        if (fresh.length > st.externalUnseen) st.toast(`Novo vídeo da IA: ${fresh[0].title || fresh[0].original_request || fresh[0].file}`, 'success')
        st.setExternalUnseen(fresh.length)
      }
    }
    tick()
    const t = setInterval(tick, open ? 4000 : 10000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [open, tab])

  const total =
    tab === 'canvas' ? history.reduce((a, h) => a + (h.cost ?? 0), 0) : tab === 'claude' ? (external ?? []).reduce((a, v) => a + (v.cost ?? 0), 0) : 0

  const externalCards: Card[] = useMemo(
    () =>
      (external ?? []).map((v) => {
        const url = fileUrl(v)
        return {
          key: v.id,
          src: url,
          prompt: v.prompt ?? '',
          title: v.title ?? undefined,
          request: v.original_request ?? undefined,
          model: v.model?.split('/').pop() ?? '',
          duration: v.duration ?? undefined,
          resolution: v.resolution ?? undefined,
          aspect: v.aspect_ratio ?? undefined,
          cost: v.cost ?? undefined,
          createdAt: new Date(v.created_at).getTime(),
          source: v.source === 'claude' || v.source === 'finish' ? v.source : 'cli',
          downloadHref: `${url}?download=1`,
          downloadName: v.file,
          onCanvas: () => {
            setView(null)
            onOpenExternal(v, false)
          },
          // a cópia com acabamento não existe na OpenRouter: não dá para estender nem editar
          onGenerate:
            v.source === 'finish'
              ? undefined
              : () => {
                  setView(null)
                  onOpenExternal(v, true)
                },
        } satisfies Card
      }),
    [external, onOpenExternal],
  )

  const q = query.trim().toLowerCase()
  const match = (text: string) => !q || text.toLowerCase().includes(q)
  const sorter = <T extends { createdAt: number; cost?: number }>(a: T, b: T) =>
    sort === 'cost' ? (b.cost ?? 0) - (a.cost ?? 0) : sort === 'old' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt

  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [failure, fail] = useState(false)
  const active = useStudio((s) => s.project?.active)
  useEffect(() => {
    if (!open) return
    let current = true
    call<ProjectSummary[]>('GET', '/projects').then(
      (list) => {
        if (current) {
          setProjects(list)
          fail(false)
        }
      },
      () => {
        if (current) fail(true)
      },
    )
    return () => {
      current = false
    }
  }, [open, active, tab])

  async function showProject(id: string) {
    try {
      const studio = useStudio.getState()
      if (studio.busy || studio.saving || studio.saveFailed) {
        useStore.getState().toast('Conclua as alterações no projeto aberto antes de trocar.', 'error')
        return
      }
      await studio.open(id)
      studio.setStage('publish')
      studio.setView('studio')
      setView(null)
      setOpen(false)
    } catch {
      useStore.getState().toast('Não foi possível abrir esse projeto. Atualize a galeria e tente de novo.', 'error')
    }
  }
  const exports: Card[] = (projects ?? []).flatMap((p) =>
    (p.exports ?? []).map((o) => ({
      key: p.id + '-' + o.kind,
      src: studioUrl(p, o.file, o.at),
      model: o.kind === 'film' ? 'Filme' : 'Trailer',
      title: p.title,
      prompt: '',
      poster: studioUrl(p, p.cover, p.updatedAt),
      duration: o.duration != null ? Math.round(o.duration * 10) / 10 : undefined,
      resolution: o.resolution,
      aspect: p.aspect,
      source: 'studio' as const,
      createdAt: o.at,
      downloadHref: downloadUrl(p, o.file),
      downloadName: (p.title + '-' + o.kind + '.mp4').replace(/[\\/:*?"<>|]/g, '-'),
      onProject: () => showProject(p.id),
    })),
  )
  const releaseList = exports.filter((x) => match(x.title + ' ' + x.model)).sort(sort === 'cost' ? (a, b) => b.createdAt - a.createdAt : sorter)
  const historyList = history.filter((h) => match(`${h.prompt} ${getModel(h.modelId).name}`)).sort(sorter)
  const externalList = externalCards
    .filter((c) => (source === 'all' || c.source === source) && match(`${c.prompt} ${c.title ?? ''} ${c.request ?? ''} ${c.model}`))
    .sort(sorter)

  return (
    <>
      <div className={`gallery-scrim ${open ? 'open' : ''}`} onMouseDown={() => setOpen(false)} aria-hidden="true" />
      <aside
        ref={open ? bindDialog : undefined}
        role="dialog"
        aria-modal="true"
        className={`gallery ${open ? 'open' : ''}`}
        aria-label="Galeria de vídeos"
        aria-hidden={!open}
        inert={!open}
      >
        <header className="gallery__head">
          <h3>
            <Film size={18} /> Galeria
          </h3>
          {total > 0 && (
            <span className="chip" title="Soma dos custos dos vídeos listados">
              Nesta origem {formatUsd(total)}
            </span>
          )}
          <div className="gallery__tools">
            <label className="search">
              <Search size={14} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tab === 'studio' ? 'Buscar filme ou trailer' : 'Buscar no prompt ou modelo'}
                aria-label="Buscar vídeos"
              />
              {query && (
                <button className="icon-btn" onClick={() => setQuery('')} aria-label="Limpar busca">
                  <X size={13} />
                </button>
              )}
            </label>
            <select
              className="select"
              value={tab === 'studio' && sort === 'cost' ? 'recent' : sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Ordenar"
            >
              <option value="recent">Mais recentes</option>
              <option value="old">Mais antigos</option>
              {tab !== 'studio' && <option value="cost">Mais caros</option>}
            </select>
          </div>
          <button className="icon-btn" onClick={() => setOpen(false)} data-dialog-close aria-label="Fechar galeria">
            <X size={18} />
          </button>
        </header>

        <div className="gallery__bar">
          <div className="tabs">
            <button className={tab === 'studio' ? 'on' : ''} onClick={() => setTab('studio')}>
              <Clapperboard size={13} />
              Estúdio ({exports.length})
            </button>
            <button className={tab === 'canvas' ? 'on' : ''} onClick={() => setTab('canvas')}>
              <Film size={13} /> Canvas ({history.length})
            </button>
            <button className={tab === 'claude' ? 'on' : ''} onClick={() => setTab('claude')}>
              <Bot size={13} /> IAs / CLI ({external?.length ?? 0}){unseen > 0 && <span className="badge badge--new">{unseen}</span>}
            </button>
          </div>
          {tab === 'claude' && (
            <div className="seg gallery__filter" role="group" aria-label="Origem">
              {(['all', 'claude', 'cli'] as const).map((s) => (
                <button key={s} className={source === s ? 'on' : ''} aria-pressed={source === s} onClick={() => setSource(s)}>
                  {s === 'claude' && <Bot size={12} />}
                  {s === 'cli' && <Terminal size={12} />}
                  {s === 'all' ? 'Todos' : SOURCE_LABEL[s]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="gallery__scroll">
          {tab === 'studio' ? (
            failure ? (
              <p className="hint center">Não foi possível carregar os filmes locais.</p>
            ) : !projects ? (
              <p role="status" className="hint center">
                Abrindo a galeria…
              </p>
            ) : !exports.length ? (
              <div className="gallery__empty">
                <Clapperboard size={30} />
                <strong>Seus curtas e trailers</strong>
                <p className="hint">Os arquivos montados em Edição e Publicação aparecem aqui. Para conferir cada plano, abra Vídeos no projeto.</p>
                <button
                  className="btn"
                  onClick={() => {
                    setOpen(false)
                    useStudio.getState().setView('studio')
                  }}
                >
                  Voltar ao Estúdio
                </button>
              </div>
            ) : !releaseList.length ? (
              <p className="hint center">Nenhum filme ou trailer encontrado.</p>
            ) : (
              <div className="gallery__grid">
                {releaseList.map((c) => (
                  <VideoCard key={c.key} c={c} onOpen={setView} />
                ))}
              </div>
            )
          ) : tab === 'canvas' ? (
            history.length === 0 ? (
              <div className="gallery__empty">
                <Film size={28} />
                <strong>Nenhum vídeo ainda</strong>
                <p className="hint">Os vídeos gerados no canvas aparecem aqui, mesmo depois de fechar o app.</p>
              </div>
            ) : historyList.length === 0 ? (
              <p className="hint center">Nada encontrado para “{query}”.</p>
            ) : (
              <div className="gallery__grid">
                {historyList.map((h) => (
                  <HistoryCard
                    key={h.id}
                    h={h}
                    onOpen={setView}
                    onAddToCanvas={(item) => {
                      setView(null)
                      onAddToCanvas(item)
                    }}
                  />
                ))}
              </div>
            )
          ) : external === null ? (
            <div className="gallery__empty">
              <Bot size={28} />
              <strong>API local indisponível</strong>
              <p className="hint">Abra o VideoMaking pelo atalho do app instalado (ou rode npm run dev) para ver os vídeos das IAs e da CLI.</p>
            </div>
          ) : external.length === 0 ? (
            <div className="gallery__empty">
              <Bot size={28} />
              <strong>Nenhum vídeo das IAs ou da CLI</strong>
              <p className="hint">
                Peça um vídeo ao Claude ou ao Codex (conecte em Configurações → IAs) ou use <code>npm run vm -- gerar "..."</code>.
              </p>
            </div>
          ) : externalList.length === 0 ? (
            <p className="hint center">Nada encontrado com esses filtros.</p>
          ) : (
            <div className="gallery__grid">
              {externalList.map((c) => (
                <VideoCard key={c.key} c={c} onOpen={setView} />
              ))}
            </div>
          )}
        </div>
      </aside>
      {view && open && <Lightbox c={view} onClose={() => setView(null)} />}
    </>
  )
}
