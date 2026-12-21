import { useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Download,
  ExternalLink,
  ImagePlus,
  Images,
  MessagesSquare,
  Pencil,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Video,
} from 'lucide-react'
import { downloadUrl, fileUrl, rateOf, readFileAsDataUrl, useStudio, type Project, type Shot } from './api'
import { flushEdits, TextField, Field, Notice, Spin, StageFooter, usd, useApi } from './ui'
import { useStore } from '../lib/store'
import { MODES, ShotChat } from './ShotsStage'
import { RunBanner } from './Stages2'
import { Sequence, shotImage, timecode } from './Sequence'
import './board.css'

export function Costs({ p }: { p: Project }) {
  const { run } = useApi()
  const e = p.estimate
  const known = !e.priceUnknown && !e.uncertain
  const exact = (n: number) => 'US$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
  return (
    <div className="cost-body">
      <div className="cost-grid">
        <span>
          Registrado <b>{exact(p.spent)}</b>
        </span>
        <span>
          Falta produzir <b>{known ? '≈ ' + usd(e.total) : 'A confirmar'}</b>
        </span>
        <span>
          Previsão total <b>{known ? '≈ ' + usd(p.spent + e.total) : 'A confirmar'}</b>
        </span>
      </div>
      <p>
        Registrado no projeto, incluindo reservas · Diretor {exact(e.byKind.llm ?? 0)} · Imagens {exact(e.byKind.image ?? 0)} · Vídeos{' '}
        {exact(e.byKind.video ?? 0)} · Som {exact(e.byKind.audio ?? 0)}
      </p>
      <p>
        Faltam {e.missingRefs} referências e {e.missingStarts} quadros iniciais (≈ {usd(e.images)}). Vídeos previstos{' '}
        {known ? '≈ ' + usd(e.videos + e.forecast) : 'com custo a confirmar'}.
      </p>
      {!!e.uncovered && (
        <p>
          Inclui uma projeção de {e.uncovered}s ainda sem planos {known ? '(≈ ' + usd(e.forecast) + ')' : ''}.
        </p>
      )}
      <p>
        O cálculo considera os itens conhecidos e a duração prevista. Novas consultas ao Diretor, imagens ainda não planejadas, novas tentativas e
        extras de publicação podem aumentar o total.
      </p>
      {e.uncertain && <p className="bad">Envio incerto. Confira a atividade da OpenRouter antes de refazer.</p>}
      {p.spendLog.length > 0 && (
        <details>
          <summary>Histórico de gastos ({p.spendLog.length})</summary>
          {p.spendLog
            .slice()
            .reverse()
            .map((x, i) => (
              <p key={i}>
                {new Date(x.at).toLocaleString('pt-BR')} · {x.what} · {exact(x.usd)}
              </p>
            ))}
        </details>
      )}
      {!p.budget.approvedAt && (
        <Field label="Teto do Diretor (US$)" hint="Antes de aprovar a produção. Zero bloqueia IA.">
          <input
            type="number"
            min={0}
            max={10}
            step={0.05}
            key={p.planningLimit}
            defaultValue={p.planningLimit ?? 0.5}
            onBlur={(e) => {
              if (e.target.value && Number(e.target.value) !== (p.planningLimit ?? 0.5))
                void run('Salvando', 'PUT', '/fields', { planningLimit: Number(e.target.value) })
            }}
          />
        </Field>
      )}
    </div>
  )
}

function estimateFor(s: Shot, p: Project) {
  const quote = p.quotes[s.id]?.price
  if (quote == null) return null
  const cfg = useStudio.getState().settings
  const frame = cfg?.frameProvider ? cfg.frameCostUsd : cfg?.imageCostUsd
  return quote + (s.frameMode === 'start_image' && !s.startFrame ? (frame ?? 0) : 0)
}
const stateName = { todo: 'Na fila', running: 'Gerando', done: 'Pronto', error: 'Revisar' }

function VideoInspector({ p, s, i }: { p: Project; s: Shot; i: number }) {
  const { run, busy, act } = useApi()
  const dialog = useStore((x) => x.dialog)
  const models = useStudio((x) => x.videoModels)
  const [editing, setEditing] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const q = p.quotes[s.id]
  const path = '/shots/' + s.id
  const estimate = estimateFor(s, p)
  const charged = !!(s.jobId || s.clip || s.uncertain)
  const resume = !!(s.jobId && !s.jobFailed && s.status !== 'done' && !s.uncertain)
  const issues = s.warnings ?? []
  const redoAllowed = !busy && !!p.budget.approvedAt && !p.continuation && !p.pendingPlan && estimate != null
  async function redo() {
    if (!(await flushEdits(p.id))) return
    if (
      !useStudio
        .getState()
        .project?.shots.find((x) => x.id === s.id)
        ?.prompt.trim()
    ) {
      useStore.getState().toast('Escreva o prompt antes de refazer o vídeo.', 'error')
      return
    }
    const ok = await dialog({
      title: (charged ? 'Refazer' : 'Tentar novamente') + ' o plano ' + (i + 1) + '?',
      message:
        (s.uncertain ? 'O envio anterior pode ter sido cobrado. Confira a atividade na OpenRouter antes de reenviar. ' : '') +
        'Um novo envio custa aproximadamente ' +
        usd(estimate) +
        '. ' +
        (p.shots[i + 1]?.frameMode === 'prev_last' ? 'O próximo plano depende do último quadro deste. Confira a continuidade depois.' : ''),
      confirmLabel: charged ? 'Refazer e cobrar' : 'Enviar · ' + usd(estimate),
      danger: charged,
    })
    if (ok) await run('Iniciando', 'POST', '/run', { task: 'videos', redoShot: s.id })
  }
  const mode = MODES[s.frameMode]
  const rejected = s.review?.ok === false
  return (
    <aside className="board-inspector">
      <div className="board-heading">
        <span className="kicker">Plano {String(i + 1).padStart(2, '0')}</span>
        <span className={'clip-state ' + s.status}>{stateName[s.status]}</span>
      </div>
      <h3>{s.title}</h3>
      {s.summary && <p>{s.summary}</p>}
      <div className="clip-data">
        <mode.icon size={14} />
        {mode.label} · {s.duration}s
      </div>
      {s.cost != null && <div className="clip-data">Último vídeo · {usd(s.cost)}</div>}
      {s.status === 'running' && (
        <div className="st-meter">
          <div className="st-meter__bar">
            <i style={{ width: (s.progress ?? 4) + '%' }} />
          </div>
          <span>{s.detail || 'Enviando…'}</span>
        </div>
      )}
      {s.status === 'todo' && s.detail && <small>{s.detail}</small>}
      {s.error && (
        <p role="alert" className="bad">
          {s.error}
        </p>
      )}
      {s.uncertain && (
        <a className="text-action" target="_blank" rel="noreferrer" href="https://openrouter.ai/activity">
          Conferir cobrança na OpenRouter <ExternalLink size={12} />
        </a>
      )}
      {rejected && (
        <Notice tone="warn">
          <div className="supervisor">
            <strong>O supervisor encontrou um problema</strong>
            {s.review!.issues.map((x) => (
              <p key={x.what}>{x.what}</p>
            ))}
            <div className="st-actions">
              <button className="btn btn--sm btn--soft" disabled={!redoAllowed} onClick={redo}>
                <RotateCcw size={13} /> Refazer com a correção · {usd(estimate)}
              </button>
              <button className="btn btn--sm" disabled={!!busy} onClick={() => run('Salvando', 'POST', '/accept', { shotId: s.id })}>
                <Check size={13} /> Aceitar assim
              </button>
            </div>
          </div>
        </Notice>
      )}
      {s.review?.ok && (
        <div className="clip-data">
          <Check size={14} className="okc" /> {s.review.accepted ? 'Aceito por você' : 'Aprovado pelo supervisor'}
        </div>
      )}
      {s.stale && <Notice tone="warn">O plano anterior mudou. Confira se os quadros ainda combinam.</Notice>}
      {s.edited && <Notice tone="warn">O vídeo ainda usa a versão anterior do plano.</Notice>}
      {!!issues.length && (
        <details className="clip-issues">
          <summary>{issues.length === 1 ? 'Um aviso sobre o clipe' : issues.length + ' avisos sobre o clipe'}</summary>
          {issues.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      <Field label="Modelo deste plano">
        <select
          disabled={!!busy || resume}
          value={s.videoModel || ''}
          onChange={(e) => run('Ajustando', 'POST', path + '/production', { model: e.target.value })}
        >
          <option value="">Padrão do projeto</option>
          {s.videoModel && !q?.options.some((o) => o.id === s.videoModel) && (
            <option disabled value={s.videoModel}>
              {s.videoModel} · indisponível
            </option>
          )}
          {q?.options.map((o) => (
            <option key={o.id} value={o.id}>
              {usd(o.cost)} · {models.find((m) => m.id === o.id)?.name ?? o.id} · {o.resolution}
            </option>
          ))}
        </select>
        <small>
          {resume
            ? 'Já enviado · retome a geração para consultar o mesmo pedido.'
            : estimate == null
              ? 'Preço indisponível'
              : 'Novo envio ≈ ' + usd(estimate)}
        </small>
      </Field>
      <div className="st-actions">
        <button className="btn btn--sm" disabled={!!busy || resume} onClick={() => upload.current?.click()}>
          <ImagePlus size={14} />
          Enviar quadro
        </button>
        <input
          hidden
          ref={upload}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            if (
              (s.startFrame || s.frameMode === 'prev_last') &&
              !(await dialog({
                title: 'Substituir o início do plano?',
                message: 'A imagem enviada será o novo quadro inicial. O vídeo, se já existir, continuará igual até você refazê-lo.',
                confirmLabel: 'Usar imagem',
              }))
            )
              return
            await act('Enviando quadro', async () =>
              run('Enviando', 'POST', path + '/upload-start', { dataUrl: await readFileAsDataUrl(f), activate: true }),
            )
          }}
        />
        <button className="btn btn--sm" aria-expanded={editing} disabled={!!busy || resume} onClick={() => setEditing(!editing)}>
          <Pencil size={13} />
          Prompt
        </button>
        {(s.status === 'error' || s.status === 'done') && !resume && (
          <button className="btn btn--sm btn--soft" disabled={!redoAllowed} onClick={redo}>
            <RotateCcw size={13} />
            {charged ? 'Refazer' : 'Tentar de novo'} · {usd(estimate)}
          </button>
        )}
      </div>
      {editing && (
        <div className="shot-chat">
          <Field label="Prompt de vídeo" hint="Ctrl+S ou saia do campo para salvar. Alterar o texto não gera um novo vídeo.">
            <TextField area mono rows={6} value={s.prompt} onSave={(prompt) => run('Salvando', 'PUT', path, { prompt })} />
          </Field>
          <button className="btn btn--sm" onClick={() => setEditing(false)}>
            Concluir
          </button>
        </div>
      )}
      <details className="inspect-chat">
        <summary>
          <MessagesSquare size={15} /> Conversar com o Diretor
        </summary>
        <ShotChat s={s} inspect />
      </details>
      {s.takes?.some((t) => t.clip !== s.clip) && (
        <details>
          <summary>Comparar versões</summary>
          {s.takes
            .filter((t) => t.clip !== s.clip)
            .map((t) => (
              <div key={t.clip}>
                <video controls preload="none" src={fileUrl(p, t.clip, t.clipAt ?? 1)} />
                <button
                  className="btn btn--sm"
                  disabled={!!busy}
                  onClick={async () => {
                    if (
                      await dialog({
                        title: 'Restaurar esta versão?',
                        message: 'O clipe escolhido voltará ao curta sem nova geração. Revise a continuidade do plano seguinte.',
                        confirmLabel: 'Restaurar',
                      })
                    )
                      await run('Restaurando', 'POST', path + '/restore', { clip: t.clip })
                  }}
                >
                  Restaurar · {t.model ?? 'vídeo anterior'}
                </button>
              </div>
            ))}
        </details>
      )}
    </aside>
  )
}

function preselect(p: Project) {
  const active = p.shots.find((s) => s.status === 'running' || s.status === 'error')
  const recent = p.shots.filter((s) => s.status === 'done').sort((a, b) => (b.clipAt ?? 0) - (a.clipAt ?? 0))[0]
  return active ?? (p.run.state === 'review' || p.run.state === 'paused' ? recent : null) ?? p.shots[0]
}

export function VideosStage({ p, show }: { p: Project; show: (tool: 'budget' | 'video') => void }) {
  const { busy, run } = useApi()
  const { settings, videoModels, setStage } = useStudio()
  const [selection, select] = useState<{ id: string; runAt: number }>()
  const board = useRef<HTMLElement>(null)
  const s = p.shots.find((x) => x.id === selection?.id && selection.runAt === p.run.updatedAt) ?? preselect(p)
  const model = videoModels.find((x) => x.id === settings?.videoModel)
  const rate = rateOf(model, p.budget.resolution)
  const pending = p.shots.filter((x) => x.status !== 'done')
  const done = p.shots.length - pending.length
  const high = p.lint.some((x) => x.severity === 'alta')
  const blocked = p.continuation || p.pendingPlan || pending.some((x) => !x.prompt.trim())
  const missing = p.refs.filter((r) => !r.image && pending.some((x) => x.refs.includes(r.code) && (!x.jobId || x.jobFailed)))
  const stuck = pending[0]?.uncertain || pending[0]?.jobFailed
  const review = p.run.state === 'review' && !p.active
  // na produção completa quem continua a fila é o painel do topo
  const producing = !!p.production && !p.production.finishedAt
  const incomplete = p.estimate.priceUnknown || p.estimate.uncertain
  const starts = pending.filter((x) => x.frameMode === 'start_image' && !x.startFrame && (!x.jobId || x.jobFailed)).length
  const cost = p.estimate.videos + starts * (settings?.frameProvider ? settings.frameCostUsd : (settings?.imageCostUsd ?? 0))
  const canGo = !!p.budget.approvedAt && !!pending.length && !p.active && !high && !blocked && !missing.length && !stuck && !p.estimate.priceUnknown
  if (!s)
    return (
      <div className="work-empty">
        <Clapperboard size={29} />
        <h3>Defina as cenas primeiro</h3>
        <p>Escreva os planos ou peça ao Diretor que divida o roteiro.</p>
        <button className="btn" onClick={() => setStage('shots')}>
          Abrir Planos <ArrowRight size={14} />
        </button>
      </div>
    )
  const i = p.shots.indexOf(s)
  const start = p.shots.slice(0, i).reduce((a, x) => a + x.duration, 0)
  const frame = shotImage(p, s)
  const choose = (id: string, scroll = false) => {
    select({ id, runAt: p.run.updatedAt })
    if (scroll) board.current?.scrollIntoView({ block: 'nearest' })
  }
  const label = review ? 'Aprovar e continuar' : pending[0]?.jobId && !stuck ? 'Retomar geração' : done ? 'Continuar geração' : 'Gerar curta'
  return (
    <div className="st-stack">
      <div className="st-banner">
        <button className="video-tariff" disabled={!!busy} onClick={() => show('video')}>
          <SlidersHorizontal size={15} />
          <strong>{model?.name ?? settings?.videoModel ?? 'Escolher modelo'}</strong>
          <span>
            {p.budget.resolution} · {rate != null ? usd(rate) + '/s' : 'Preço indisponível'}
          </span>
        </button>
        {pending.length > 0 && !p.active && !producing ? (
          <button
            className="btn btn--primary"
            disabled={!!busy || !canGo}
            onClick={async () => {
              if (!(await flushEdits(p.id))) return
              if (useStudio.getState().project?.shots.some((x) => x.status !== 'done' && !x.prompt.trim())) {
                useStore.getState().toast('Preencha o prompt dos planos pendentes antes de gerar.', 'error')
                return
              }
              select(undefined)
              await run('Iniciando', 'POST', '/run', { task: 'videos' })
            }}
          >
            <Play size={15} />
            {label} · {pending.length} {pending.length === 1 ? 'plano' : 'planos'}
            {!incomplete && ' · ≈ ' + usd(cost)}
          </button>
        ) : (
          <span className="clip-count">
            {p.active ? <Spin on /> : <Check size={14} />} {done} de {p.shots.length} prontos
          </span>
        )}
      </div>
      <RunBanner p={p} task="videos" />
      {!!pending.length && !p.active && (
        <div className="production-check">
          {high || blocked ? (
            <button onClick={() => setStage('shots')}>
              <AlertTriangle size={14} />
              Revise os planos antes de gerar <ArrowRight size={14} />
            </button>
          ) : (
            <span>
              <Check size={14} />
              Planos verificados
            </span>
          )}
          {missing.length ? (
            <button onClick={() => setStage('images')}>
              <Images size={14} />
              Prepare {missing.map((r) => r.name).join(', ')} <ArrowRight size={14} />
            </button>
          ) : (
            <span>
              <Check size={14} />
              Referências prontas
            </span>
          )}
          {starts > 0 && (
            <span>
              Inclui {starts} {starts === 1 ? 'quadro inicial' : 'quadros iniciais'}
            </span>
          )}
          {p.estimate.priceUnknown ? (
            <button onClick={() => show('video')}>Trocar modelo sem preço</button>
          ) : (
            !!p.budget.approvedAt &&
            p.estimate.total > p.remaining + 1e-9 && (
              <button onClick={() => show('budget')}>
                <AlertTriangle size={14} />
                Falta {usd(p.estimate.total - p.remaining)} no projeto
              </button>
            )
          )}
          {stuck && (
            <button onClick={() => choose(pending[0].id, true)}>
              Revisar envio com falha <ArrowRight size={14} />
            </button>
          )}
          {model && !model.studioCompatible && <span>Este modelo oferece menos controle de continuidade.</span>}
        </div>
      )}
      <section className="board" ref={board} aria-label="Monitor de vídeo">
        <div className="board-screen">
          <div className="board-player">
            {s.clip ? (
              <video controls key={s.clip} src={fileUrl(p, s.clip, s.clipAt ?? 1)} aria-label={s.title} poster={frame} />
            ) : frame ? (
              <img key={s.id} src={frame} alt={s.title} />
            ) : (
              <div className="blank-frame">
                <Video size={31} />
                <strong>{s.title}</strong>
                <span>
                  {s.frameMode === 'prev_last'
                    ? 'Aguardando o último quadro do plano anterior'
                    : s.frameMode === 'none'
                      ? 'Plano sem quadro inicial'
                      : 'Quadro inicial pendente'}
                </span>
              </div>
            )}
          </div>
          <div className="monitor-foot">
            <button className="icon-btn" aria-label="Plano anterior" disabled={!i} onClick={() => choose(p.shots[i - 1].id)}>
              <ChevronLeft size={16} />
            </button>
            <b>{timecode(start)}</b>
            <span>–</span>
            <b>{timecode(start + s.duration)}</b>
            <button className="icon-btn" aria-label="Próximo plano" disabled={i === p.shots.length - 1} onClick={() => choose(p.shots[i + 1].id)}>
              <ChevronRight size={16} />
            </button>
            <small>
              {s.clip ? 'Vídeo' : frame ? 'Quadro inicial' : 'Prévia'} · {p.idea.aspect}
            </small>
            {s.clip && (
              <a href={downloadUrl(p, s.clip)} download className="icon-btn" title="Baixar vídeo" aria-label="Baixar vídeo">
                <Download size={15} />
              </a>
            )}
          </div>
        </div>
        <VideoInspector key={s.id} p={p} s={s} i={i} />
      </section>
      <Sequence p={p} selected={s.id} onSelect={(id) => choose(id, true)} showImages />
      <div className="clip-queue">
        <div className="queue-header">
          <h3>Fila de produção</h3>
          <span>
            {done} de {p.shots.length} prontos
          </span>
        </div>
        {p.shots.map((x, k) => (
          <button key={x.id} aria-pressed={x.id === s.id} onClick={() => choose(x.id, true)}>
            <b>{String(k + 1).padStart(2, '0')}</b>
            <span>{x.title}</span>
            <span className={'clip-state ' + x.status}>
              {x.review?.ok === false ? 'Conferir' : x.stale || x.edited ? 'Alterado' : x.status === 'running' && x.progress ? x.progress + '%' : stateName[x.status]}
            </span>
            <span>{x.duration}s</span>
            <span>
              {x.status === 'done' ? usd(x.cost) : x.jobId && !x.jobFailed ? 'Enviado' : x.uncertain ? 'Conferir' : '≈ ' + usd(estimateFor(x, p))}
            </span>
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
      <StageFooter
        stage={done + ' de ' + p.shots.length + ' prontos'}
        next="Som"
        label="Ir para Som"
        disabled={!done}
        onApprove={() => setStage('sound')}
      />
    </div>
  )
}
