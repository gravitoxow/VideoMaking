import { bindDialog } from '../lib/dialog'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BadgeAlert,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Clapperboard,
  Coins,
  FileText,
  AudioLines,
  Focus,
  Frame,
  HardDrive,
  Image as ImageIcon,
  Images,
  Lightbulb,
  ListVideo,
  PanelRight,
  Rocket,
  Scissors,
  Settings2,
  SlidersHorizontal,
  StickyNote,
  Wallet,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useStore } from '../lib/store'
import { call, nextAction, STAGES, stageState, useStudio, type ProjectSummary, type Project, type Stage } from './api'
import { BibleStage, IdeaStage, ScriptStage } from './Stages1'
import { ImagesStage } from './ImagesStage'
import { ShotsStage } from './ShotsStage'
import { BudgetCard } from './Stages2'
import { EditStage, PublishStage } from './Stages3'
import { StudioSettings } from './StudioSettings'
import { ImageModelPicker, TextModelPicker, VideoModelPicker } from './ModelPicker'
import { VideosStage, Costs } from './Board'
import { SoundStage } from './SoundStage'
import { ProduceCard, ProductionPanel } from './Produce'
import { Library } from './Library'
import { discardEdits, retryEdits, flushEdits, Notice, Spin, TextField, usd, useApi } from './ui'
import './studio.css'
import './workspace.css'
import './strips.css'

type Tool = 'produce' | 'settings' | 'manual' | 'director' | 'image' | 'frame' | 'video' | 'editor' | 'budget' | 'costs'
type OpenTool = (tool: Tool) => void
const stages: Record<Stage, [LucideIcon, string, string]> = {
  idea: [Lightbulb, 'Ideia', 'Defina o ponto de partida do curta.'],
  script: [FileText, 'Roteiro', 'Escreva as cenas ou trabalhe com o Diretor.'],
  bible: [BookOpen, 'Bíblia visual', 'Fixe a aparência dos personagens, cenários e objetos.'],
  shots: [ListVideo, 'Planos', 'Organize a ação, o tempo e a continuidade de cada plano.'],
  images: [Images, 'Imagens', 'Prepare as referências e os quadros iniciais.'],
  videos: [Clapperboard, 'Vídeos', 'Confira os planos antes de iniciar a geração.'],
  sound: [AudioLines, 'Som', 'Componha a trilha e grave a narração.'],
  edit: [Scissors, 'Edição', 'Ajuste a sequência, as transições e o acabamento do filme.'],
  publish: [Rocket, 'Publicação', 'Prepare a capa, o trailer e os arquivos de lançamento.'],
}
// cada fase tem a cor da sua tira, como no quadro de filmagem de um set
const phase: Record<Stage, string> = {
  idea: 'write',
  script: 'write',
  bible: 'prep',
  shots: 'prep',
  images: 'prep',
  videos: 'shoot',
  sound: 'finish',
  edit: 'finish',
  publish: 'finish',
}
const status = { approved: 'Aprovado', done: 'Concluído', draft: 'Em edição', running: 'Gerando', error: 'Revisar', empty: 'Pendente' }

function StageStrips({ p }: { p: Project }) {
  const { stage, setStage } = useStudio()
  return (
    <nav className="strips" aria-label="Etapas do projeto">
      {STAGES.map(({ id, label, short }) => {
        const [Icon] = stages[id]
        const state = stageState(p, id)
        return (
          <button
            key={id}
            className={'strip phase-' + phase[id] + ' state-' + state}
            aria-label={label}
            aria-current={stage === id ? 'step' : undefined}
            title={label + ': ' + status[state].toLowerCase() + ' (Alt+' + short + ')'}
            onClick={() => setStage(id)}
          >
            <Icon size={17} />
            <span>{label}</span>
            {state === 'running' ? (
              <Spin on />
            ) : state === 'error' ? (
              <BadgeAlert size={15} />
            ) : state === 'approved' || state === 'done' ? (
              <Check size={15} strokeWidth={2.6} />
            ) : (
              <small>{short}</small>
            )}
          </button>
        )
      })}
    </nav>
  )
}

const shortName = (name?: string) =>
  name
    ?.split('/')
    .pop()
    ?.replace(/^[^:]+: /, '') || 'Escolher modelo'

function Inspector({ p, show }: { p: Project; show: OpenTool }) {
  const { settings: cfg, models, roles, videoModels } = useStudio()
  const { run } = useApi()
  const textModel = (id?: string) => shortName(models.find((m) => m.id === id)?.name || id)
  const ref = cfg?.imageProvider === 'gemini' ? cfg.imageModelGemini : cfg?.imageModelOpenrouter
  const buttons: [Tool, LucideIcon, string, string][] = [
    ['director', Bot, 'Diretor', textModel(roles?.smart || cfg?.directorSmart)],
    ['image', ImageIcon, 'Elementos', shortName(ref)],
    ['frame', Frame, 'Quadros iniciais', shortName(cfg?.frameProvider ? cfg.frameModel : ref)],
    ['video', Clapperboard, 'Vídeo', shortName(videoModels.find((m) => m.id === cfg?.videoModel)?.name || cfg?.videoModel)],
    ['editor', Scissors, 'Editor', textModel(roles?.editor || cfg?.editorModel)],
  ]
  const known = !p.estimate.priceUnknown && !p.estimate.uncertain
  const total = known ? p.spent + p.estimate.total : 0
  const approved = !!p.budget.approvedAt
  const limit = approved ? p.budget.limit : total
  const ratio = 100 / Math.max(total, limit, p.spent, 0.00001)
  return (
    <aside className="control-rail" aria-label="Controles de produção">
      <section className="control-group">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} /> Modelos de IA
        </h2>
        {buttons.map(([id, Icon, label, name]) => (
          <button className="model-choice" key={id} disabled={p.active || !!p.busy} title={label + ' · ' + name} onClick={() => show(id)}>
            <Icon size={17} />
            <span>
              <small>{label}</small>
              <b>{name}</b>
            </span>
            <ChevronDown size={14} />
          </button>
        ))}
      </section>
      <section className="control-group finance">
        <h2 className="panel-title">
          <Wallet size={15} /> Orçamento{' '}
          <button className="text-action" onClick={() => show('costs')}>
            Detalhes
          </button>
        </h2>
        <div className="finance-total">
          <b>{known ? usd(total) : 'A confirmar'}</b>
          <span>previsto</span>
        </div>
        <div className="finance-track" aria-hidden="true">
          <i style={{ width: p.spent * ratio + '%' }} />
          <i style={{ width: known ? p.estimate.total * ratio + '%' : '0' }} />
        </div>
        <dl>
          <div>
            <dt>
              <i /> Registrado
            </dt>
            <dd>{usd(p.spent)}</dd>
          </div>
          <div>
            <dt>
              <i /> Falta gerar
            </dt>
            <dd>{known ? '≈ ' + usd(p.estimate.total) : '—'}</dd>
          </div>
          {approved ? (
            <div className={p.remaining < 0 ? 'bad' : ''}>
              <dt>Saldo do limite</dt>
              <dd>{usd(p.remaining)}</dd>
            </div>
          ) : (
            <div>
              <dt>Teto do Diretor</dt>
              <dd>{usd(p.planningLimit ?? 0.5)}</dd>
            </div>
          )}
        </dl>
        {approved && known && total > limit && <p className="over-budget">Estimativa acima do limite em {usd(total - limit)}.</p>}
        <button className="btn" onClick={() => show('budget')}>
          <CircleDollarSign size={15} />
          {approved ? 'Editar limite' : 'Definir orçamento'}
        </button>
      </section>
      <section className="control-group continuity">
        <h2 className="panel-title">
          <StickyNote size={15} /> Continuidade
        </h2>
        <TextField
          area
          rows={3}
          value={p.memory ?? ''}
          onSave={(memory) => run('Salvando', 'PUT', '/fields', { memory })}
          placeholder="Notas para o Diretor. Ex.: a janela fica atrás da mesa."
        />
      </section>
    </aside>
  )
}

function Panel({ title, children, close, icon: Icon }: { title: string; children: ReactNode; close: () => void; icon: LucideIcon }) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal control-dialog" ref={bindDialog} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>
            <Icon size={19} />
            {title}
          </h2>
          <button className="icon-btn" data-dialog-close aria-label="Fechar" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

function Workspace({ p, show }: { p: Project; show: OpenTool }) {
  const { stage, setStage, open, busy, saving, saveFailed } = useStudio()
  const next = nextAction(p)
  const [reload, setReload] = useState(0)
  const discard = async () => {
    const ok = await useStore
      .getState()
      .dialog({
        title: 'Descartar alterações não salvas?',
        message: 'O Estúdio vai reabrir a última versão salva deste projeto no computador.',
        confirmLabel: 'Descartar alterações',
        danger: true,
      })
    if (!ok) return
    try {
      await discardEdits(p.id)
      setReload((n) => n + 1)
    } catch {
      useStore.getState().toast('Não foi possível reabrir o projeto. Tente novamente.', 'error')
    }
  }
  const [controls, setControls] = useState(() => window.innerWidth > 810 && localStorage.getItem('vm-inspector') !== '0')
  const [focus, setFocus] = useState(false)
  const [, , hint] = stages[stage]
  const working = busy ?? p.busy ?? (saving ? 'Salvando' : null)
  const toggle = () => {
    localStorage.setItem('vm-inspector', controls ? '0' : '1')
    setControls(!controls)
    setFocus(false)
  }
  const scrolling = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrolling.current?.scrollTo(0, 0)
  }, [stage])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector('.modal-backdrop,.gallery.open') || useStore.getState().galleryOpen || e.repeat) return
      if (e.altKey && !e.ctrlKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        setStage(STAGES[Number(e.key) - 1].id)
      }
      if (e.key === 'Escape') setFocus(false)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [setStage])
  return (
    <div className="workspace">
      <header className="project-bar">
        <button
          className="back-library"
          disabled={!!busy}
          onClick={async () => {
            if (await flushEdits(p.id)) await open(null)
          }}
          title="Voltar para todos os projetos"
          aria-label="Meus projetos"
        >
          <ArrowLeft size={17} />
        </button>
        <div className="project-name">
          <strong title={p.title}>{p.title}</strong>
          <small>
            {p.idea.targetSeconds} segundos em {p.idea.aspect}, {p.budget.resolution}
          </small>
        </div>
        <div className="bench-actions">
          <div className="bench-status" role="status" title={working ?? 'Projeto local, salvo em ' + new Date(p.updatedAt).toLocaleString('pt-BR')}>
            {working ? (
              <>
                <Spin on />
                <span>{working}…</span>
              </>
            ) : saveFailed ? (
              <span className="bad">Falha ao salvar</span>
            ) : (
              <>
                <HardDrive size={14} />
                <span>Salvo no PC</span>
              </>
            )}
          </div>
          {stage !== next.stage && (
            <button className="next-step" onClick={() => setStage(next.stage)} title={'Próximo passo: ' + next.label}>
              <small>Próximo passo</small>
              <span>{next.label}</span>
            </button>
          )}
          {!p.production && !p.outputs.film && stage !== 'idea' && (
            <button className="btn btn--marker" title="O Estúdio faz as etapas que faltam" onClick={() => show('produce')}>
              <Wand2 size={15} />
              Produzir curta completo
            </button>
          )}
          {(!controls || focus) && (
            <button className="btn btn--shell" title="Gastos e previsão" onClick={() => show('costs')}>
              <Coins size={14} />
              {usd(p.spent)}
            </button>
          )}
          <button className="icon-btn" aria-label="Ajustes do Estúdio" title="Ajustes do Estúdio" onClick={() => show('settings')}>
            <Settings2 size={17} />
          </button>
          <button className="icon-btn" aria-label="Modo foco" title="Modo foco (Esc para sair)" aria-pressed={focus} onClick={() => setFocus(!focus)}>
            <Focus size={17} />
          </button>
          <button
            className="icon-btn"
            aria-label="Controles de produção"
            aria-pressed={controls && !focus}
            title="Modelos, orçamento e continuidade"
            onClick={() => (focus && controls ? setFocus(false) : toggle())}
          >
            <PanelRight size={17} />
          </button>
        </div>
      </header>
      {!focus && <StageStrips p={p} />}
      <div className={'desk phase-' + phase[stage]}>
      <main className="workbench">
        {saveFailed && (
          <div className="budget-gate" role="alert">
            <span>Geração bloqueada até salvar as alterações.</span>
            <button className="btn btn--sm" disabled={saving} onClick={() => retryEdits(p.id)}>
              Tentar salvar
            </button>
            <button className="btn btn--sm" disabled={saving || !!busy} onClick={discard}>
              Descartar
            </button>
          </div>
        )}
        <div className="bench-scroll" ref={scrolling}>
          <div className="stage-content" key={stage + reload}>
            <header className="stage-head">
              <h1>{stages[stage][1]}</h1>
              <p>{hint}</p>
            </header>
            {p.recovered && <Notice tone="warn">Versão recuperada. Confira os últimos pedidos na OpenRouter antes de reaprovar o orçamento.</Notice>}
            {(stage === 'images' || stage === 'videos') && !p.budget.approvedAt && !p.production && (
              <div className="budget-gate">
                <Wallet size={17} />
                <span>Defina um limite para liberar as gerações pagas.</span>
                <button className="btn btn--sm" onClick={() => show('budget')}>
                  Revisar orçamento <ChevronRight size={13} />
                </button>
              </div>
            )}
            <ProductionPanel p={p} open={() => show('produce')} />
            {stage === 'idea' && <IdeaStage p={p} produce={() => show('produce')} />}
            {stage === 'script' && <ScriptStage p={p} />}
            {stage === 'bible' && <BibleStage p={p} />}
            {stage === 'shots' && <ShotsStage p={p} />}
            {stage === 'images' && <ImagesStage p={p} chooseModel={show} />}
            {stage === 'videos' && <VideosStage p={p} show={show} />}
            {stage === 'sound' && <SoundStage p={p} />}
            {stage === 'edit' && <EditStage p={p} />}
            {stage === 'publish' && <PublishStage p={p} />}
          </div>
        </div>
      </main>
      {controls && !focus && <Inspector key={reload} p={p} show={show} />}
      </div>
    </div>
  )
}

export function StudioView() {
  const { project: p, projectId, open, refresh, loadModels, offer } = useStudio()
  const [tool, show] = useState<Tool | null>(null)
  useEffect(() => {
    // veio do botão "Produzir curta completo" da biblioteca
    if (p && offer) {
      useStudio.setState({ offer: false })
      show('produce')
    }
  }, [p, offer])
  const [list, setList] = useState<ProjectSummary[] | null>(null)
  const [error, setError] = useState('')
  const loadList = useCallback(() => {
    setError('')
    call<ProjectSummary[]>('GET', '/projects')
      .then(setList)
      .catch((e) => setError(e.message))
  }, [])
  const close = () => show(null)
  useEffect(() => {
    void loadModels()
  }, [loadModels])
  useEffect(() => {
    if (!projectId) loadList()
    else if (!p)
      open(projectId).catch((e) => {
        useStore.getState().toast('Não foi possível abrir o projeto. ' + e.message, 'error')
        return open(null)
      })
  }, [projectId, p, loadList, open])
  const live = p?.active || p?.run.state === 'running'
  useEffect(() => {
    if (!projectId && !list?.some((x) => x.runState === 'running')) return
    const timer = setInterval(projectId ? refresh : loadList, live || !projectId ? 1600 : 10000)
    return () => clearInterval(timer)
  }, [projectId, refresh, live, loadList, list])
  return (
    <div className="studio">
      {p ? (
        <Workspace key={p.id} p={p} show={show} />
      ) : projectId ? (
        <div className="studio-loading">Abrindo projeto…</div>
      ) : (
        <Library list={list} reload={loadList} error={error} settings={() => show('settings')} />
      )}
      {(tool === 'settings' || tool === 'manual') && (
        <StudioSettings
          manual={tool === 'manual'}
          onClose={() => {
            close()
            void loadModels()
            void refresh()
          }}
        />
      )}
      {(tool === 'image' || tool === 'frame') && (
        <ImageModelPicker initialFrame={tool === 'frame'} onClose={close} configure={() => show('manual')} />
      )}
      {tool === 'video' && p && (
        <VideoModelPicker
          seconds={
            p.shots.length ? p.shots.filter((s) => s.status !== 'done' && !s.videoModel).reduce((a, s) => a + s.duration, 0) : p.idea.targetSeconds
          }
          resolution={p.budget.resolution}
          onClose={close}
        />
      )}
      {(tool === 'editor' || tool === 'director') && (
        <TextModelPicker field={tool === 'director' ? 'directorSmart' : 'editorModel'} onClose={close} />
      )}
      {tool === 'produce' && p && (
        <Panel title="Produzir curta completo" icon={Wand2} close={close}>
          <ProduceCard p={p} onDone={close} />
        </Panel>
      )}
      {tool === 'budget' && p && (
        <Panel title="Orçamento de produção" icon={Wallet} close={close}>
          <BudgetCard p={p} onDone={close} />
        </Panel>
      )}
      {tool === 'costs' && p && (
        <Panel title="Custos do projeto" icon={Coins} close={close}>
          <Costs p={p} />
          <button className="btn" onClick={() => show('budget')}>
            Orçamento de produção <ArrowRight size={15} />
          </button>
        </Panel>
      )}
    </div>
  )
}
