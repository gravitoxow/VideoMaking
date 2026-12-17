import { Board, Economy } from './Board'
import { ArrowRight, Brain, Check, Clapperboard, FileText, Film, Image as ImageIcon, Lightbulb, LayoutList, Plus, Rocket, Scissors, Settings, Trash2, Users, Video } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { call, nextAction, STAGES, stageState, suggestStage, useStudio, type ProjectSummary, type Stage, type StageState } from './api'
import { BibleStage, IdeaStage, ScriptStage } from './Stages1'
import { ImagesStage, ShotsStage, VideosStage } from './Stages2'
import { EditStage, PublishStage } from './Stages3'
import { StudioSettings } from './StudioSettings'
import { TextModelPicker, VideoModelPicker } from './ModelPicker'
import { usd } from './ui'
import './studio.css'

const STAGE_INFO: Record<Stage, { icon: typeof Film; title: string; text: string }> = {
  idea: { icon: Lightbulb, title: 'Qual é a história?', text: 'Conte a ideia do seu jeito. O Diretor ajuda a transformá-la em logline e avisa de riscos para fazer em IA.' },
  script: { icon: FileText, title: 'Roteiro', text: 'Primeiro um rascunho rápido e barato; quando gostar, refine a versão final com o modelo forte.' },
  bible: { icon: Users, title: 'Personagens e cenários', text: 'Cada personagem e lugar ganha um código e uma descrição fixa. É isso que mantém o rosto igual em todos os blocos.' },
  shots: { icon: LayoutList, title: 'Planos e continuidade', text: 'O filme vira blocos de até 15 s. Para cada um, o Diretor decide como o primeiro quadro é montado; a checagem automática aponta erros de continuidade antes de gastar.' },
  images: { icon: ImageIcon, title: 'Imagens de referência', text: 'Gere (ou envie) a imagem de cada personagem, cenário e quadro de partida. Aprove o orçamento para liberar.' },
  videos: { icon: Video, title: 'Gerar os vídeos', text: 'Escolha o modelo, aprove o orçamento e clique em gerar. O resto é automático, com pausa depois do 1º bloco.' },
  edit: { icon: Scissors, title: 'Edição e montagem', text: 'O editor decide cortes e transições; o app emenda os blocos no quadro exato, mixa a trilha e acerta o volume no padrão do YouTube.' },
  publish: { icon: Rocket, title: 'Thumbnail, trailer e YouTube', text: 'Pacote de lançamento: título, descrição, thumbnail 1280x720 com título, trailer e legendas.' },
}

const STATE_LABEL: Record<StageState, string> = { empty: 'vazio', draft: 'rascunho', approved: 'aprovado', running: 'gerando', done: 'pronto', error: 'erro' }

const nameOf = (models: { id: string; name: string }[], id?: string) => models.find((m) => m.id === id)?.name ?? id?.split('/').pop() ?? '…'

export function StudioView() {
  const { project: p, projectId, open, refresh, stage, setStage, busy } = useStudio()
  const toast = useStore((s) => s.toast)
  const dialog = useStore((s) => s.dialog)
  const [list, setList] = useState<ProjectSummary[]>([])
  const [pro, setPro] = useState(localStorage.getItem('vm-pro')==='1')
  const [settings, setSettings] = useState(false)
  const [picker, setPicker] = useState<null | 'video' | 'editor'>(null)
  const { settings: cfg, roles, models, videoModels, loadModels } = useStudio()
  const loadList = useCallback(() => call<ProjectSummary[]>('GET', '/projects').then(setList).catch(() => undefined), [])

  useEffect(() => {
    loadModels()
  }, [loadModels])
  useEffect(() => {
    loadList()
    if (projectId && !p) open(projectId).catch(() => open(null))
  }, [loadList, projectId, p, open])

  // acompanha o piloto automático
  const live = !!p && (p.active || p.run.state === 'running')
  useEffect(() => {
    if (!projectId) return
    const t = setInterval(refresh, live ? 1500 : 8000)
    return () => clearInterval(t)
  }, [projectId, live, refresh])
  useEffect(() => {
    loadList()
  }, [p?.updatedAt, loadList])

  async function create() {
    const np = await call<{ id: string }>('POST', '/projects', { title: 'Novo curta' })
    await open(np.id)
    setStage('idea')
  }

  async function remove(id: string, title: string) {
    const ok = await dialog({ title: `Apagar "${title}"?`, message: 'Apaga roteiro, imagens e vídeos deste projeto do seu computador. Não dá para desfazer.', confirmLabel: 'Apagar projeto', danger: true })
    if (!ok) return
    try {
      await call('DELETE', `/projects/${id}`)
      if (id === projectId) await open(null)
      loadList()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    }
  }

  return (
    <div className="studio">
      <aside className="studio__side">
        <button className="btn btn--primary" onClick={create}>
          <Plus size={15} /> Novo curta
        </button>
        <div className="studio__list">
          {list.map((x) => (
            <div key={x.id} className={`studio__proj ${x.id === projectId ? 'on' : ''}`} onClick={() => open(x.id).then(() => useStudio.setState((s) => ({ stage: s.project ? suggestStage(s.project) : 'idea' })))}>
              <strong>{x.title}</strong>
              {!!x.shots && <progress max={x.shots} value={x.done}/> }
              <small>
                {x.done}/{x.shots} blocos · {usd(x.spent)}
              </small>
              <button
                className="icon-btn danger"
                aria-label="Apagar"
                onClick={(e) => {
                  e.stopPropagation()
                  remove(x.id, x.title)
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
        <button className="btn btn--ghost" onClick={() => setSettings(true)}>
          <Settings size={15} /> Configurações do Estúdio
        </button>
      </aside>

      <main className="studio__main">
        {!p ? (
          <div className="studio__welcome">
            <Clapperboard size={42} />
            <h1>
              Estúdio de <span className="grad">curtas</span> com IA
            </h1>
            <p>Da ideia ao YouTube, com um Diretor que escreve o roteiro, planeja os blocos de vídeo com checagem de continuidade e gera tudo sozinho dentro do orçamento que você aprovar.</p>
            <ol>
              <li>Ideia → roteiro → personagens e cenários</li>
              <li>Shots em blocos de até 15 s, com quadro de continuidade</li>
              <li>Imagens de referência → vídeos → montagem → thumbnail, trailer e texto do YouTube</li>
            </ol>
            <button className="btn btn--primary btn--lg" onClick={create}>
              <Plus size={16} /> {list.length ? 'Criar outro curta' : 'Criar meu primeiro curta'}
            </button>
          </div>
        ) : (
          <>
            {p.recovered && <div className="st-notice warn">Recuperamos a versão anterior. Confira os últimos pedidos na OpenRouter antes de reaprovar o orçamento ou alterar o teto.</div>}
            <header className="studio__head">
              <h2>
                <Film size={18} /> {p.title}
              </h2>
              {(() => {
                const na = nextAction(p)
                return (
                  <button className={`studio__next ${na.tone ?? ''}`} onClick={() => setStage(na.stage)} data-tip="O que fazer agora">
                    <span>Próximo passo</span> <b>{na.label}</b> <ArrowRight size={14} />
                  </button>
                )
              })()}
              <div className="studio__spent" data-tip={`Diretor ${usd(p.estimate.byKind?.llm ?? 0)} · imagens ${usd(p.estimate.byKind?.image ?? 0)} · vídeos ${usd(p.estimate.byKind?.video ?? 0)}`}>
                {p.budget.limit > 0 ? (
                  <>
                    Projeto: <b>{usd(p.spent)}</b> / {usd(p.budget.limit)}
                  </>
                ) : (
                  <>
                    Gasto: <b>{usd(p.spent)}</b> · {p.shots.length?'falta produzir':'vídeo previsto'} {p.estimate.priceUnknown?'sem preço':'≈ '+usd(p.estimate.total)}
                  </>
                )}
              </div>
              {(busy ?? p.busy) && <div className="studio__busy">{busy ?? p.busy}…</div>}
              <button className="btn" aria-pressed={pro} onClick={()=>{setPro(!pro);localStorage.setItem('vm-pro',pro?'0':'1')}}>{pro?'Simplificar':'Modo profissional'}</button>
            </header>
            {pro && <div className="modelbar" aria-label="Modelos em uso">
              <button onClick={() => setSettings(true)} data-tip="Ideias e rascunhos / roteiro final e shots">
                <Brain size={14} /> <span>Diretor</span> <b>{nameOf(models, roles?.fast)} + {nameOf(models, roles?.smart)}</b>
              </button>
              <button onClick={() => setPicker('video')} data-tip="Modelo que gera os vídeos">
                <Video size={14} /> <span>Vídeo</span> <b>{videoModels.find((m) => m.id === cfg?.videoModel)?.name ?? cfg?.videoModel ?? '…'}</b>
              </button>
              <button onClick={() => setSettings(true)} data-tip="Quem gera as imagens">
                <ImageIcon size={14} /> <span>Imagens</span> <b>{cfg?.imageProvider === 'gemini' ? 'Gemini (Google)' : 'OpenRouter'}</b>
              </button>
              <button onClick={() => setPicker('editor')} data-tip="Modelo que decide cortes e montagem">
                <Scissors size={14} /> <span>Editor</span> <b>{nameOf(models, roles?.editor)}</b>
              </button>
            </div>}
            <nav className="studio__steps" aria-label="Etapas">
              {STAGES.map((s) => {
                const st = stageState(p, s.id)
                return (
                  <button key={s.id} className={`step ${stage === s.id ? "now" : ""} s-${st}`} onClick={() => setStage(s.id as Stage)}>
                    <span className="step__n">{st === 'done' || st === 'approved' ? <Check size={12} /> : s.short}</span>
                    <span className="step__t">
                      {s.label}
                      <small>{STATE_LABEL[st]}</small>
                    </span>
                  </button>
                )
              })}
            </nav>
            <div className="studio__stage">
              <div className="stagehead">
                {(() => {
                  const I = STAGE_INFO[stage].icon
                  return <I size={22} />
                })()}
                <div>
                  <h1>{STAGE_INFO[stage].title}</h1>
                  <p>{STAGE_INFO[stage].text}</p>
                </div>
              </div>
              {['shots','videos','images'].includes(stage) && !!p.shots.length && <div style={{marginBottom:16}}><Board key={p.id} p={p}/></div>}
              {stage === 'idea' && <IdeaStage p={p} />}
              {['idea','shots','script'].includes(stage) && <div style={{marginBlock:16}}><Economy key={p.id} p={p}/></div>}
              {stage === 'script' && <ScriptStage p={p} />}
              {stage === 'bible' && <BibleStage p={p} />}
              {stage === 'shots' && <ShotsStage p={p} />}
              {stage === 'images' && <ImagesStage p={p} />}
              {stage === 'videos' && <VideosStage p={p} />}
              {stage === 'edit' && <EditStage p={p} />}
              {stage === 'publish' && <PublishStage p={p} />}
            </div>
          </>
        )}
      </main>
      {settings && <StudioSettings onClose={() => setSettings(false)} />}
      {picker === 'video' && p && <VideoModelPicker seconds={p.shots.reduce((a, s) => a + s.duration, 0) || p.idea.targetSeconds} resolution={p.budget.resolution} onClose={() => setPicker(null)} />}
      {picker === 'editor' && <TextModelPicker field="editorModel" title="Qual modelo é o editor?" subtitle="Decide cortes, ordem, transições e cartelas do filme." onClose={() => setPicker(null)} />}
    </div>
  )
}
