import { bindDialog } from '../lib/dialog'
import { useRef, useState } from 'react'
import {
  ArrowRight,
  Box,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  Frame,
  ImagePlus,
  Layers,
  MapPin,
  Maximize2,
  PencilLine,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useStore } from '../lib/store'
import { downloadUrl, fileUrl, readFileAsDataUrl, useStudio, type Project, type Ref } from './api'
import { RunBanner } from './Stages2'
import { Field, Notice, Spin, StageFooter, usd, useApi } from './ui'
import './images.css'

const kinds = {
  character: { label: 'Personagem', plural: 'Personagens', icon: UserRound },
  location: { label: 'Cenário', plural: 'Cenários', icon: MapPin },
  prop: { label: 'Objeto', plural: 'Objetos', icon: Box },
  frame: { label: 'Quadro inicial', plural: 'Quadros iniciais', icon: Frame },
}
type Asset = {
  id: string
  kind: Ref['kind'] | 'frame'
  name: string
  code: string
  prompt: string
  file?: string
  status?: string
  error?: string
  face?: boolean
  outdated?: boolean
  path: string
  needed: string[]
}
function collect(p: Project) {
  const assets: Asset[] = p.refs.map((r) => ({
    id: 'ref-' + r.code,
    kind: r.kind,
    name: r.name,
    code: r.code,
    prompt: r.imagePrompt || r.lock || r.description,
    status: r.status,
    file: r.image,
    error: r.status === 'error' ? r.error : undefined,
    face: !!r.baseImage,
    outdated: r.imageOutdated,
    path: '/refs/' + r.code,
    needed: [],
  }))
  p.shots.forEach((s, i) => {
    if (s.frameMode !== 'start_image') return
    const wanted = new Set([
      ...(s.startImage?.refs?.length ? s.startImage.refs : s.refs),
      ...s.refs.filter((code) => p.refs.some((r) => r.code === code && (r.kind !== 'character' || r.baseImage))),
    ])
    assets.push({
      id: 'shot-' + s.id,
      kind: 'frame',
      name: s.title,
      code: 'PLANO ' + String(i + 1).padStart(2, '0'),
      prompt: s.startImage?.prompt || s.summary,
      status: s.startStatus,
      error: s.startStatus === 'error' ? s.error : undefined,
      file: s.startFrame,
      path: '/shots/' + s.id,
      needed: [...wanted].filter((code) => !p.refs.some((r) => r.code === code && r.image)),
    })
  })
  return assets
}

function useAsset(p: Project, a: Asset) {
  const { busy, run, act } = useApi()
  const dialog = useStore((s) => s.dialog)
  const cfg = useStudio((s) => s.settings)
  const input = useRef<HTMLInputElement>(null)
  const frame = a.kind === 'frame'
  const unit = frame && cfg?.frameProvider ? cfg.frameCostUsd : cfg?.imageCostUsd
  const blocked = !!busy || p.active
  const paid = blocked || !p.budget.approvedAt
  const price = unit == null ? 'usa créditos' : '≈ ' + usd(unit)
  const model = frame && cfg?.frameProvider ? cfg.frameModel : cfg?.imageProvider === 'gemini' ? cfg.imageModelGemini : cfg?.imageModelOpenrouter
  async function generate(change = '') {
    if (
      !change &&
      a.file &&
      !(await dialog({
        title: 'Gerar outra versão de “' + a.name + '”?',
        message: 'Uma nova geração (' + price + ') vai substituir apenas esta imagem. Os vídeos existentes continuam iguais.',
        confirmLabel: 'Refazer imagem',
      }))
    )
      return
    return run(change ? 'Ajustando imagem' : 'Gerando imagem', 'POST', a.path + (frame ? '/start-frame' : '/generate'), { change })
  }
  async function clear() {
    if (
      await dialog({
        title: 'Remover a imagem de “' + a.name + '”?',
        message: 'O item e a descrição continuam na Bíblia. A imagem deixa de ser usada nas próximas gerações.',
        danger: true,
        confirmLabel: 'Remover imagem',
      })
    )
      return run('Removendo', 'POST', a.path + '/clear')
  }
  const upload = (
    <input
      hidden
      type="file"
      accept="image/png,image/jpeg,image/webp"
      ref={input}
      onChange={async (e) => {
        const f = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (!f) return
        if (
          a.file &&
          !(await dialog({
            title: 'Substituir a imagem de “' + a.name + '”?',
            message: 'O arquivo selecionado passa a ser usado neste item. A troca é local e gratuita.',
            confirmLabel: 'Usar arquivo',
          }))
        )
          return
        await act('Enviando', async () =>
          run('Enviando', 'POST', a.path + (frame ? '/upload-start' : '/upload'), { as: 'image', dataUrl: await readFileAsDataUrl(f) }),
        )
      }}
    />
  )
  return { blocked, paid, price, model, generate, clear, upload, browse: () => input.current?.click() }
}

function AssetTile({ p, a, open }: { p: Project; a: Asset; open: (edit: boolean) => void }) {
  const { paid, blocked, price, generate, upload, browse } = useAsset(p, a)
  const { icon: Icon, label } = kinds[a.kind]
  const warning = a.error || (a.outdated ? (a.face ? 'Foto ou descrição alterada · refaça a ficha' : 'Descrição alterada') : null)
  const waiting = a.status === 'running'
  return (
    <article className={'asset' + (warning ? ' attention' : '')}>
      <button className="asset-preview" aria-label={'Ver ' + a.name} onClick={() => open(false)}>
        {a.file ? <img src={fileUrl(p, a.file, 1)} alt={a.name} loading="lazy" /> : <Icon size={31} strokeWidth={1.4} />}
        {waiting && (
          <span className="asset-wait">
            <Spin on /> Gerando
          </span>
        )}
        <span className="expand">
          <Maximize2 size={14} />
        </span>
      </button>
      <div className="asset-info">
        <div className="asset-kind">
          <Icon size={13} />
          {label}
          <span>{a.code}</span>
        </div>
        <div className="asset-name">
          <strong title={a.name}>{a.name}</strong>
          {warning ? (
            <CircleAlert size={15} className="st-warn" aria-label="Revisar" />
          ) : a.file ? (
            <CircleCheck size={15} className="okc" aria-label="Pronta" />
          ) : null}
        </div>
        {a.face && <small>Foto da Bíblia vinculada</small>}
        {warning && (
          <button className="asset-warning" onClick={() => open(false)}>
            {warning}
          </button>
        )}
        {!a.file && !!a.needed.length && <small title={a.needed.join(', ')}>Aguarda {a.needed.length} ref.</small>}
      </div>
      <div className="asset-actions">
        {a.file ? (
          <button className="btn btn--sm" onClick={() => open(true)}>
            <PencilLine size={13} /> Ajustar
          </button>
        ) : (
          <button
            className="btn btn--sm"
            title={!p.budget.approvedAt ? 'Aprove o orçamento primeiro' : a.needed.join(', ')}
            disabled={paid || !!a.needed.length}
            onClick={() => generate()}
          >
            <Sparkles size={13} /> Gerar <small>{price}</small>
          </button>
        )}
        {a.file && (
          <button
            className="icon-btn"
            title={'Refazer · ' + price}
            aria-label={'Refazer ' + a.name}
            disabled={paid || !!a.needed.length}
            onClick={() => generate()}
          >
            <RefreshCw size={14} />
          </button>
        )}
        <button
          className="icon-btn"
          title="Enviar arquivo do computador"
          aria-label={'Enviar imagem de ' + a.name}
          onClick={browse}
          disabled={blocked}
        >
          <Upload size={15} />
        </button>
        {upload}
      </div>
    </article>
  )
}

function AssetViewer({
  p,
  a,
  edit,
  close,
  move,
  count,
  index,
}: {
  p: Project
  a: Asset
  edit: boolean
  close: () => void
  move: (d: number) => void
  count: number
  index: number
}) {
  const { paid, blocked, price, model, generate, clear, upload, browse } = useAsset(p, a)
  const [change, setChange] = useState('')
  const [zoom, setZoom] = useState(false)
  const [previous, setPrevious] = useState<string>()
  const [before, compare] = useState(false)
  const { icon: Icon, label } = kinds[a.kind]
  const file = before ? previous : a.file
  async function replace(note = '') {
    if (await generate(note)) {
      setPrevious(a.file)
      compare(false)
      setChange('')
    }
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        if (blocked || change || ['TEXTAREA', 'INPUT'].includes((e.target as HTMLElement).tagName)) return
        if (e.key === 'ArrowRight') move(1)
        if (e.key === 'ArrowLeft') move(-1)
      }}
    >
      <section className="modal asset-viewer" ref={bindDialog} role="dialog" aria-modal="true" aria-label={'Imagem · ' + a.name}>
        <header>
          <h2>
            <Icon size={17} />
            {a.name}
          </h2>
          <div className="st-actions">
            {a.file && (
              <a className="icon-btn" title="Baixar original" aria-label="Baixar original" href={downloadUrl(p, a.file)} download>
                <Download size={16} />
              </a>
            )}
            <button className="icon-btn" disabled={count < 2 || blocked || !!change} aria-label="Imagem anterior" onClick={() => move(-1)}>
              <ChevronLeft size={17} />
            </button>
            <span className="mono">
              {index + 1} / {count}
            </span>
            <button className="icon-btn" disabled={count < 2 || blocked || !!change} aria-label="Próxima imagem" onClick={() => move(1)}>
              <ChevronRight size={17} />
            </button>
            <button className="icon-btn" data-dialog-close aria-label="Fechar" onClick={close}>
              <X size={18} />
            </button>
          </div>
        </header>
        <div className="viewer-body">
          <div className="viewer-left">
            <div className={'viewer-image' + (zoom ? ' enlarged' : '')}>
              {file ? <img src={fileUrl(p, file, 1)} alt={a.name} /> : <Icon size={54} />}
            </div>
            {a.file && (
              <div className="st-actions">
                <button className="btn btn--sm" onClick={() => setZoom(!zoom)}>
                  {zoom ? <ZoomOut size={15} /> : <ZoomIn size={15} />}
                  {zoom ? 'Encaixar' : 'Tamanho original'}
                </button>
                {previous && (
                  <button className="btn btn--sm" aria-pressed={before} onClick={() => compare(!before)}>
                    {before ? 'Ver atual' : 'Ver anterior'}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="viewer-info">
            <div className="tag-line">
              {label} · {a.code}
            </div>
            {a.error && <Notice tone="bad">{a.error}</Notice>}
            {a.outdated && <Notice tone="warn">A descrição mudou desde a última geração.</Notice>}
            {!p.budget.approvedAt && <Notice>Aprove o orçamento para usar a IA. Enviar um arquivo é gratuito.</Notice>}
            {a.file && (
              <>
                <Field label="Ajustar imagem" hint="A IA recebe esta imagem e altera apenas este item.">
                  <textarea
                    autoFocus={edit}
                    value={change}
                    onChange={(e) => setChange(e.target.value)}
                    maxLength={1200}
                    rows={4}
                    placeholder="Ex.: troque só a cor da camisa para azul."
                  />
                </Field>
                <button className="btn btn--primary" disabled={paid || !change.trim() || before} onClick={() => replace(change.trim())}>
                  <Sparkles size={14} />
                  Aplicar · {price}
                </button>
              </>
            )}
            <small>Modelo · {model}</small>
            <details open={!a.file}>
              <summary>Prompt da imagem</summary>
              <p>{a.prompt || 'Ainda sem descrição.'}</p>
            </details>
            {!!a.needed.length && <small>Antes de gerar, prepare {a.needed.join(', ')}.</small>}
            <button className="btn" disabled={paid || !!a.needed.length || before} onClick={() => replace()}>
              <RefreshCw size={14} />
              {a.file ? 'Refazer' : 'Gerar'} · {price}
            </button>
            <button className="btn" disabled={blocked || before} onClick={browse}>
              <Upload size={14} /> Enviar arquivo
            </button>
            {upload}
            {a.kind !== 'frame' && a.file && (
              <button
                className="btn btn--ghost danger"
                disabled={blocked || before}
                onClick={async () => {
                  if (await clear()) close()
                }}
              >
                <Trash2 size={14} />
                Remover imagem
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

export function ImagesStage({ p, chooseModel }: { p: Project; chooseModel: (id: 'frame' | 'image') => void }) {
  const { run, busy } = useApi()
  const { settings: cfg, setStage } = useStudio()
  const [filter, setFilter] = useState('all')
  const [pending, setPending] = useState(false)
  const [active, select] = useState<{ id: string; edit: boolean }>()
  const assets = collect(p)
  const missing = assets.filter((a) => !a.file).length
  const visible = assets.filter((a) => (filter === 'all' || filter === a.kind) && (!pending || !a.file || a.error || a.outdated))
  const item = assets.find((a) => a.id === active?.id)
  const pool = item && visible.includes(item) ? visible : assets
  const index = item ? pool.indexOf(item) : -1
  const locked = !!busy || p.active || !p.budget.approvedAt
  const unmade = p.estimate.missingRefs
  const base = cfg?.imageProvider === 'gemini' ? cfg.imageModelGemini : cfg?.imageModelOpenrouter
  const frames = cfg?.frameProvider ? cfg.frameModel : base
  return (
    <div className="st-stack">
      <div className="asset-toolbar">
        <div className="asset-count">
          <Layers size={18} />
          <b>
            {assets.length - missing} / {assets.length}
          </b>{' '}
          prontas
        </div>
        <div className="st-actions">
          {unmade > 0 && (
            <button className="btn" disabled={locked} onClick={() => run('Gerando referências', 'POST', '/run', { task: 'images', refsOnly: true })}>
              Só Bíblia ({unmade}) · {usd(cfg ? unmade * cfg.imageCostUsd : null)}
            </button>
          )}
          <button
            className="btn btn--primary"
            disabled={locked || !missing}
            onClick={() => run('Gerando imagens', 'POST', '/run', { task: 'images' })}
          >
            <Sparkles size={15} />
            Gerar pendentes ({missing}) · {usd(p.estimate.images)}
          </button>
        </div>
      </div>
      <div className="quick-models">
        <button onClick={() => chooseModel('image')} title={base}>
          <SlidersHorizontal size={14} />
          Elementos <b>{base?.split('/').pop()}</b>
        </button>
        <button onClick={() => chooseModel('frame')} title={frames}>
          <Frame size={14} />
          Quadros <b>{frames?.split('/').pop()}</b>
        </button>
      </div>
      {p.refs.some((r) => r.kind === 'character' && r.baseImage) && (
        <small className="stage-note">
          A foto do rosto é enviada ao modelo de elementos e ao de quadros iniciais nas cenas que usam o personagem. Trocar a foto não altera imagens
          já prontas.
        </small>
      )}
      <RunBanner p={p} task="images" />
      {assets.length > 0 ? (
        <>
          <div className="asset-tabs">
            <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              Todas
            </button>
            {Object.entries(kinds).map(
              ([k, { plural }]) =>
                assets.some((a) => a.kind === k) && (
                  <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}>
                    {plural}
                  </button>
                ),
            )}
            <label className="st-check">
              <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} /> Pendências
            </label>
          </div>
          <div className="asset-grid">
            {visible.map((a) => (
              <AssetTile key={a.id} a={a} p={p} open={(edit) => select({ id: a.id, edit })} />
            ))}
          </div>
          {!visible.length && (
            <Notice>
              Nenhuma pendência nesta seleção.{' '}
              <button className="text-action" onClick={() => setPending(false)}>
                Ver tudo
              </button>
            </Notice>
          )}
          {item && (
            <AssetViewer
              key={item.id}
              a={item}
              p={p}
              count={pool.length}
              index={index}
              edit={!!active?.edit}
              close={() => select(undefined)}
              move={(d) => select({ id: pool[(index + d + pool.length) % pool.length].id, edit: false })}
            />
          )}
          <p className="stage-note">
            Os elementos da Bíblia são preparados primeiro. Depois o Estúdio combina as referências de cada plano no quadro inicial.
          </p>
        </>
      ) : (
        <div className="work-empty">
          <ImagePlus size={28} />
          <h3>Prepare as referências</h3>
          <p>Crie os personagens e cenários na Bíblia ou escolha um quadro inicial em Planos.</p>
          <button className="btn" onClick={() => setStage('bible')}>
            Abrir Bíblia <ArrowRight size={15} />
          </button>
        </div>
      )}
      <StageFooter
        stage={missing ? missing + ' imagens pendentes' : 'Referências prontas'}
        next="Vídeos"
        label="Ir para Vídeos"
        disabled={!!busy}
        onApprove={() => setStage('videos')}
      />
    </div>
  )
}
