import { Check, Clapperboard, Film, Plus, Settings, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { call, STAGES, stageState, suggestStage, useStudio, type ProjectSummary, type Stage, type StageState } from './api'
import { BibleStage, IdeaStage, ScriptStage } from './Stages1'
import { ImagesStage, ShotsStage, VideosStage } from './Stages2'
import { EditStage, PublishStage } from './Stages3'
import { StudioSettings } from './StudioSettings'
import { usd } from './ui'
import './studio.css'

const STATE_LABEL: Record<StageState, string> = { empty: 'vazio', draft: 'rascunho', approved: 'aprovado', running: 'gerando', done: 'pronto', error: 'erro' }

export function StudioView() {
  const { project: p, projectId, open, refresh, stage, setStage, busy } = useStudio()
  const toast = useStore((s) => s.toast)
  const dialog = useStore((s) => s.dialog)
  const [list, setList] = useState<ProjectSummary[]>([])
  const [settings, setSettings] = useState(false)
  const loadList = useCallback(() => call<ProjectSummary[]>('GET', '/projects').then(setList).catch(() => undefined), [])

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
            <p>Da ideia ao YouTube, com um Diretor que escreve o roteiro, planeja os blocos de vídeo sem erro de continuidade e gera tudo sozinho dentro do orçamento que você aprovar.</p>
            <ol>
              <li>Ideia → roteiro → personagens e cenários</li>
              <li>Shots em blocos de até 15 s, com quadro de continuidade</li>
              <li>Imagens de referência → vídeos → montagem → thumbnail, trailer e texto do YouTube</li>
            </ol>
            <button className="btn btn--primary btn--lg" onClick={create}>
              <Plus size={16} /> Criar meu primeiro curta
            </button>
          </div>
        ) : (
          <>
            <header className="studio__head">
              <h2>
                <Film size={18} /> {p.title}
              </h2>
              <div className="studio__spent">
                {p.budget.limit > 0 ? (
                  <>
                    Projeto: <b>{usd(p.spent)}</b> / {usd(p.budget.limit)}
                  </>
                ) : (
                  <>
                    Gasto: <b>{usd(p.spent)}</b> · estimativa total ≈ {usd(p.estimate.total)}
                  </>
                )}
              </div>
              {busy && <div className="studio__busy">{busy}…</div>}
            </header>
            <nav className="studio__steps" aria-label="Etapas">
              {STAGES.map((s) => {
                const st = stageState(p, s.id)
                return (
                  <button key={s.id} className={`step ${stage === s.id ? 'now' : ''} ${st}`} onClick={() => setStage(s.id as Stage)}>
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
              {stage === 'idea' && <IdeaStage p={p} />}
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
    </div>
  )
}
