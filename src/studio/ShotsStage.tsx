import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Images,
  Link2,
  MessagesSquare,
  Mic,
  Plus,
  Ruler,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { call, useStudio, type Project, type Shot } from './api'
import { flushEdits, Field, LintList, Notice, Spin, StageFooter, StaleNotice, TextField, usd, useApi } from './ui'
import { Sequence, shotImage, timecode } from './Sequence'
import './plans.css'

export const MODES = {
  start_image: { label: 'Quadro inicial', icon: ImageIcon, tip: 'Gera uma imagem com os elementos da cena para iniciar o plano.' },
  prev_last: { label: 'Continuar do anterior', icon: Link2, tip: 'Começa no último quadro do plano anterior.' },
  none: { label: 'Só referências', icon: Images, tip: 'Usa as referências disponíveis, sem fixar o primeiro quadro.' },
}

const sizes: [NonNullable<Shot['size']>, string][] = [
  ['', 'Livre'],
  ['wide', 'Aberto (mostra o lugar)'],
  ['full', 'Corpo inteiro'],
  ['medium', 'Médio (cintura para cima)'],
  ['close', 'Fechado (rosto)'],
  ['extreme', 'Detalhe'],
]

/** Mostra o prompt que vai de verdade para o modelo (com descrição fixa, estilo e "Image N"). */
function PromptPreview({ p, s }: { p: Project; s: Shot }) {
  const [data, setData] = useState<{
    omitted?: string[]
    prompt: string
    refs: { n: number; code: string; name: string }[]
    missing: string[]
    first: string | null
  } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let active = true
    call<NonNullable<typeof data>>('GET', `/projects/${p.id}/shots/${s.id}/preview`).then(
      (next) => {
        if (active) {
          setData(next)
          setErr('')
        }
      },
      (e) => {
        if (active) setErr(String(e.message ?? e))
      },
    )
    return () => {
      active = false
    }
  }, [p.id, s.id, s.prompt, s.refs, s.frameMode, p.style.look, p.updatedAt])
  if (err) return <small className="bad">{err}</small>
  if (!data) return <small>carregando…</small>
  return (
    <div className="st-preview">
      <div className="st-chips">
        {data.first && <span className="st-chip">1º quadro: {data.first === 'prev_last' ? 'fim do plano anterior' : 'quadro inicial'}</span>}
        {data.refs.map((r) => (
          <span key={r.code} className="st-chip ok">
            Image {r.n} = {r.code}
          </span>
        ))}
        {data.omitted?.length ? <span className="st-chip">Sem anexo direto · {data.omitted.join(', ')}</span> : null}
        {data.missing.map((c) => (
          <span key={c} className="st-chip warn" data-tip="Ainda sem imagem: gere na etapa Imagens">
            {c} sem imagem
          </span>
        ))}
      </div>
      <pre className="st-pre mono">{data.prompt}</pre>
    </div>
  )
}

function SequenceChat({ p, alerts }: { p: Project; alerts: number }) {
  const { busy, run } = useApi()
  const model = useStudio((s) => s.roles?.smart)
  const [request, write] = useState('')
  const [open, toggle] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const thread = p.sequenceThread ?? []
  const last = thread.at(-1)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [open, last?.reply, thread.length])
  async function send(resolve: boolean) {
    toggle(true)
    if (
      await run(resolve ? 'Corrigindo alertas' : 'Consultando o Diretor', 'POST', resolve ? '/director/resolve' : '/director/sequence', {
        feedback: request.trim(),
      })
    ) {
      if (!resolve) write('')
    }
  }
  return (
    <section className="st-card sequence-chat">
      <div className="st-actions">
        <button className="btn btn--soft" aria-expanded={open} onClick={() => toggle(!open)}>
          <Sparkles size={15} /> Conversar sobre todos os planos
        </button>
        {alerts > 0 && (
          <button className="btn" disabled={!!busy || !!p.pendingPlan} onClick={() => send(true)}>
            Corrigir alertas com o Diretor ({alerts}) · usa créditos
          </button>
        )}
        {p.canUndoSequence && (
          <button className="btn btn--sm" disabled={!!busy} onClick={() => run('Desfazendo', 'POST', '/sequence/undo')}>
            Desfazer alterações
          </button>
        )}
      </div>
      {alerts > 0 && (
        <small>Corrigir aplica os ajustes de texto em uma consulta. Você pode desfazer antes de editar novamente. Nenhuma mídia será gerada.</small>
      )}
      {open && (
        <div className="shot-chat">
          {thread.length > 0 && (
            <div ref={log} className="thread-log" role="log">
              {thread.map((t, i) => (
                <div key={i}>
                  <strong>Você</strong>
                  <p>{t.question}</p>
                  <strong>Diretor · {t.model}</strong>
                  <p>{t.reply}</p>
                  {t.changes.length > 0 && (
                    <small>
                      {t.applied ? 'Aplicado na ocasião' : 'Proposta'} · planos {t.changes.map((c) => c.n).join(', ')}
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}
          {p.canApplySequence && last && (
            <div className="suggestion">
              {last.changes.map(({ n, patch }) => (
                <details key={n}>
                  <summary>
                    Plano {n} · {p.shots[n - 1]?.title}
                  </summary>
                  {Object.entries(patch).map(([key, value]) => (
                    <p key={key}>
                      <b>
                        {
                          (
                            {
                              duration: 'Segundos',
                              summary: 'Ação',
                              dialogue: 'Fala',
                              frameMode: 'Início',
                              refs: 'Referências',
                              scene: 'Cena',
                              title: 'Título',
                              continuityNote: 'Continuidade',
                              postNotes: 'Notas',
                              audio: 'Áudio',
                              size: 'Enquadramento',
                              camera: 'Câmera',
                              sound: 'Sons',
                              endState: 'Final do plano',
                              narration: 'Narração',
                              speaker: 'Quem fala',
                              firstMode: 'Uso do quadro',
                              prompt: 'Prompt',
                              startImage: 'Quadro',
                            } as Record<string, string>
                          )[key]
                        }
                      </b>{' '}
                      · {typeof value === 'object' ? JSON.stringify(value) : String(value) || 'Remover'}
                    </p>
                  ))}
                </details>
              ))}
              <button className="btn btn--sm" disabled={!!busy} onClick={() => run('Aplicando', 'POST', '/sequence/apply')}>
                Aplicar à sequência sem gerar mídia
              </button>
            </div>
          )}
          <textarea
            aria-label="Mensagem sobre a sequência"
            rows={2}
            value={request}
            disabled={!!busy}
            onChange={(e) => write(e.target.value)}
            placeholder="Ex.: encurte a abertura e mantenha a luz azul nos planos 2 e 3."
          />
          <div className="st-actions">
            <button className="btn btn--primary" disabled={!request.trim() || !!busy || !!p.pendingPlan} onClick={() => send(false)}>
              Enviar sobre a sequência
            </button>
            <small>{model} · usa créditos</small>
          </div>
        </div>
      )}
    </section>
  )
}

export function ShotChat({ s, inspect = false }: { s: Shot; inspect?: boolean }) {
  const { busy, run } = useApi()
  const dialog = useStore((x) => x.dialog)
  const [request, setRequest] = useState('')
  const model = useStudio((state) => state.roles?.smart)
  const last = s.thread?.at(-1)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [last?.reply])
  const patch: Partial<Shot> = {}
  if (last?.prompt?.trim() && last.prompt !== s.prompt) patch.prompt = last.prompt
  for (const key of ['summary', 'dialogue'] as const) {
    if (last?.[key] !== undefined && last[key] !== s[key]) patch[key] = last[key]
  }
  if (last?.duration && last.duration !== s.duration) patch.duration = last.duration
  async function ask(visual = false) {
    if (!request.trim() && !visual) return
    if (
      visual &&
      !(await dialog({
        title: 'Analisar o vídeo com o Diretor?',
        message: 'Envia três quadros reduzidos, o contexto e o prompt à OpenRouter. A análise usa créditos do Diretor e não inclui áudio.',
        confirmLabel: 'Analisar quadros',
      }))
    )
      return
    if (await run('Consultando o Diretor', 'POST', visual ? '/director/inspect' : '/director/consult', { shotId: s.id, feedback: request.trim() }))
      setRequest('')
  }
  return (
    <div className="shot-chat">
      {!!s.thread?.length && (
        <div className="thread-log" ref={log} role="log" aria-label="Histórico com o Diretor">
          {s.thread.map((t, i) => (
            <div key={i}>
              <strong>Você</strong>
              <p>{t.question}</p>
              <strong>Diretor {t.model}</strong>
              <p>{t.reply}</p>
            </div>
          ))}
        </div>
      )}
      {!!Object.keys(patch).length && (
        <div className="suggestion">
          <b>Alterações sugeridas</b>
          {patch.duration && (
            <p>
              Duração {s.duration}s → {patch.duration}s
            </p>
          )}
          {patch.dialogue !== undefined && <p>Fala · {patch.dialogue || 'Remover'}</p>}
          {patch.summary && <p>{patch.summary}</p>}
          {patch.prompt && (
            <details>
              <summary>Ver prompt sugerido</summary>
              <pre className="st-pre mono">{patch.prompt}</pre>
            </details>
          )}
          <button className="btn btn--soft btn--sm" disabled={!!busy} onClick={() => run('Aplicando', 'PUT', '/shots/' + s.id, patch)}>
            Aplicar ao plano sem gerar vídeo
          </button>
        </div>
      )}
      <Field label="O que você quer mudar?">
        <textarea
          rows={2}
          maxLength={1200}
          value={request}
          disabled={!!busy}
          onChange={(e) => setRequest(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !busy) {
              e.preventDefault()
              void ask()
            }
          }}
          placeholder="Ex. Encurte para 8 segundos e troque a fala por “Corre!”"
        />
      </Field>
      <div className="st-actions">
        <button className="btn btn--soft btn--sm" disabled={!!busy || !request.trim()} onClick={() => ask()} title="Ctrl + Enter">
          <Send size={14} /> Enviar ao Diretor
        </button>
        {inspect && s.clip && (
          <button className="btn btn--sm" disabled={!!busy} onClick={() => ask(true)}>
            <Eye size={14} />
            Analisar quadros
          </button>
        )}
        <small>{model} · Cada consulta usa créditos.</small>
      </div>
    </div>
  )
}

const editors = [
  { icon: Clapperboard, title: 'Cena' },
  { icon: FileCode2, title: 'Prompts' },
  { icon: MessagesSquare, title: 'Diretor' },
]

function ShotCard({
  p,
  s,
  i,
  start,
  open,
  setOpen,
}: {
  p: Project
  s: Shot
  i: number
  start: number
  open: boolean
  setOpen: (v: boolean) => void
}) {
  const { run, busy } = useApi()
  const dialog = useStore((x) => x.dialog)
  const [preview, setPreview] = useState(false)
  const [tab, setTab] = useState(0)
  const put = (patch: Partial<Shot>) => run('Salvando', 'PUT', '/shots/' + s.id, patch)
  const issues = p.lint.filter((x) => x.id === s.id)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'start' })
  }, [open])
  const durations = p.durations?.length ? p.durations : [5, 10, 15]
  const mode = MODES[s.frameMode]
  const photo = shotImage(p, s)
  const move = (d: number) => {
    const ids = p.shots.map((x) => x.id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run('Movendo', 'POST', '/shots/reorder', { ids })
  }

  async function remove() {
    if (
      await dialog({
        title: 'Remover o plano ' + (i + 1) + '?',
        message: s.clip ? 'O plano sai do curta. O vídeo já pago continua na Galeria.' : 'O plano e suas instruções sairão do projeto.',
        confirmLabel: 'Remover plano',
        danger: true,
      })
    )
      await run('Removendo', 'DELETE', '/shots/' + s.id)
  }
  function toggleRef(code: string) {
    const drop = s.refs.includes(code)
    const refs = drop ? s.refs.filter((c) => c !== code) : [...s.refs, code]
    if (s.frameMode !== 'start_image' || !s.startImage) return put({ refs })
    const old = s.startImage.refs
    return put({ refs, startImage: { ...s.startImage, refs: drop ? old.filter((c) => c !== code) : [...new Set([...old, code])] } })
  }
  return (
    <article className={'plan-row' + (open ? ' selected' : '')} ref={ref}>
      <button className="plan-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="plan-stamp">
          <b>{String(i + 1).padStart(2, '0')}</b>
          {timecode(start)}
        </span>
        {photo && <img alt="" src={photo} loading="lazy" />}
        <span className="plan-copy">
          <strong>
            {s.title || 'Plano sem título'} {s.status === 'done' && <CheckCircle2 size={14} className="okc" />}
          </strong>
          <span>{s.summary || s.scene || 'Descreva a cena e defina o prompt de vídeo.'}</span>
          <small>
            <span title={mode.tip}>
              <mode.icon size={13} />
              {s.frameMode === 'prev_last' ? 'Continua do plano ' + i : mode.label}
            </span>
            {s.audio && (
              <span>
                <Mic size={13} />
                Áudio
              </span>
            )}
            {s.refs.length > 0 && <span className="ref-list">{s.refs.join(' · ')}</span>}
          </small>
        </span>
        {!!issues.length && (
          <span className={'plan-alert ' + (issues.some((x) => x.severity === 'alta') ? 'bad' : '')}>
            <AlertTriangle size={13} />
            {issues.length}
          </span>
        )}
        <b className="plan-duration">{s.duration}s</b>
        <ChevronDown size={16} className={open ? 'rot' : ''} />
      </button>
      {open && (
        <div className="plan-edit">
          <div className="plan-tools">
            <div className="plan-tabs">
              {editors.map(({ icon: Icon, title }, k) => (
                <button key={title} aria-pressed={k === tab} onClick={() => setTab(k)}>
                  <Icon size={15} />
                  {title}
                  {k === 2 && !!s.thread?.length && <span>({s.thread.length})</span>}
                </button>
              ))}
            </div>
            <div className="plan-order">
              <button className="icon-btn" aria-label="Mover plano para cima" title="Subir" disabled={!!busy || i === 0} onClick={() => move(-1)}>
                <ArrowUp size={15} />
              </button>
              <button
                className="icon-btn"
                aria-label="Mover plano para baixo"
                title="Descer"
                disabled={!!busy || i === p.shots.length - 1}
                onClick={() => move(1)}
              >
                <ArrowDown size={15} />
              </button>
              <button className="icon-btn" aria-label="Remover plano" title="Remover plano" disabled={!!busy} onClick={remove}>
                <Trash2 size={15} />
              </button>
            </div>
          </div>
          {issues.length > 0 && <LintList issues={issues} />}
          {s.status === 'done' && (
            <Notice>Vídeo já gerado. Para incorporar as mudanças, refaça só este plano em Vídeos. Haverá nova cobrança.</Notice>
          )}
          {tab === 0 && (
            <fieldset className="scene-form" disabled={!!busy}>
              <div className="scene-meta">
                <Field label="Título do plano">
                  <TextField value={s.title} onSave={(title) => put({ title })} />
                </Field>
                <Field label="Cena">
                  <TextField value={s.scene} onSave={(scene) => put({ scene })} placeholder="Ex. Quarto" />
                </Field>
                <Field label="Duração">
                  <select value={s.duration} onChange={(e) => put({ duration: Number(e.target.value) })}>
                    {[...new Set([...durations, s.duration])]
                      .sort((a, b) => a - b)
                      .map((d) => (
                        <option key={d} value={d} disabled={!durations.includes(d)}>
                          {d} s
                        </option>
                      ))}
                  </select>
                </Field>
              </div>
              <Field label="Ação neste plano">
                <TextField area rows={2} value={s.summary} onSave={(summary) => put({ summary })} placeholder="O que acontece diante da câmera?" />
              </Field>
              <div className="st-grid">
                <Field label="Primeiro quadro" hint={mode.tip}>
                  <select
                    value={s.frameMode}
                    onChange={(e) =>
                      put({
                        frameMode: e.target.value as Shot['frameMode'],
                        startImage: e.target.value === 'start_image' ? (s.startImage ?? { prompt: s.summary, refs: s.refs }) : undefined,
                      })
                    }
                  >
                    {Object.entries(MODES).map(([key, v]) => (
                      <option key={key} value={key} disabled={key === 'prev_last' && i === 0}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="st-field">
                  <span>Elementos da Bíblia</span>
                  <div className="st-chips">
                    {p.refs.map((r) => (
                      <button
                        key={r.code}
                        className="code-pick"
                        aria-pressed={s.refs.includes(r.code)}
                        title={r.name}
                        onClick={() => toggleRef(r.code)}
                      >
                        {r.code}
                      </button>
                    ))}
                    {!p.refs.length && <small>Cadastre personagens e cenários na Bíblia.</small>}
                  </div>
                </div>
              </div>
              <div className="st-grid">
                <Field label="Enquadramento">
                  <select value={s.size ?? ''} onChange={(e) => put({ size: e.target.value as Shot['size'] })}>
                    {sizes.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Movimento de câmera · inglês">
                  <TextField value={s.camera ?? ''} onSave={(camera) => put({ camera })} placeholder="slow push in, eye level" />
                </Field>
                <Field label="Como o plano termina · inglês" hint="O próximo plano da cena começa daqui.">
                  <TextField value={s.endState ?? ''} onSave={(endState) => put({ endState })} placeholder="She holds the letter, door still open" />
                </Field>
              </div>
              <div className="st-grid">
                <Field label="Fala e legenda" hint="Uma linha por fala, com o código de quem fala.">
                  <TextField area rows={2} value={s.dialogue} onSave={(dialogue) => put({ dialogue })} placeholder={(p.refs.find((r) => r.kind === 'character')?.code ?? 'CÓDIGO') + ': Quem está aí?'} />
                </Field>
                <Field label="Sons da cena">
                  <TextField area rows={2} value={s.sound ?? ''} onSave={(sound) => put({ sound })} placeholder="Ex.: chuva no vidro, relógio, passos" />
                </Field>
                {(p.idea.voiceover || s.narration) && (
                  <Field label="Narração em off">
                    <TextField area rows={2} value={s.narration ?? ''} onSave={(narration) => put({ narration })} placeholder="Texto do narrador" />
                  </Field>
                )}
                <Field label="Notas para a edição">
                  <TextField area rows={2} value={s.postNotes} onSave={(postNotes) => put({ postNotes })} placeholder="Textos, música ou sons" />
                </Field>
              </div>
              <div className="st-banner">
                <label className="st-check">
                  <input type="checkbox" checked={s.audio} onChange={(e) => put({ audio: e.target.checked })} />
                  Gerar áudio neste plano
                </label>
                <button
                  className="btn btn--sm btn--soft"
                  onClick={() => {
                    setTab(1)
                    ref.current?.scrollIntoView({ block: 'start' })
                  }}
                >
                  <FileCode2 size={14} />
                  {s.prompt.trim() ? 'Editar prompts' : 'Escrever prompt de vídeo'}
                </button>
              </div>
            </fieldset>
          )}
          {tab === 1 && (
            <fieldset className="scene-form" disabled={!!busy}>
              <Field label="Prompt do vídeo · inglês" hint="Use [[CÓDIGO]] para ligar cada elemento à sua referência quando o modelo aceitar anexos.">
                <TextField
                  area
                  rows={6}
                  mono
                  value={s.prompt}
                  onSave={(prompt) => put({ prompt })}
                  placeholder="Wide shot. Describe the action, camera and light…"
                />
              </Field>
              <div className="st-actions">
                <button className="btn btn--sm" aria-expanded={preview} onClick={() => setPreview(!preview)}>
                  <Eye size={14} />
                  {preview ? 'Ocultar' : 'Ver'} prompt final
                </button>
                <small>Prévia local e gratuita</small>
              </div>
              {preview && <PromptPreview p={p} s={s} />}
              {s.frameMode === 'start_image' && (
                <Field
                  label="Como usar o quadro inicial"
                  hint="Guiar mantém rosto e voz pelas referências. Exato começa no próprio quadro, mas o HappyWan ignora as referências nesse modo."
                >
                  <select value={s.firstMode === 'exact' ? 'exact' : 'auto'} onChange={(e) => put({ firstMode: e.target.value as Shot['firstMode'] })}>
                    <option value="auto">Guiar (recomendado)</option>
                    <option value="exact">Começar exatamente nele</option>
                  </select>
                </Field>
              )}
              {s.frameMode === 'start_image' && (
                <Field label="Prompt do quadro inicial · inglês">
                  <TextField
                    area
                    rows={3}
                    value={s.startImage?.prompt ?? ''}
                    onSave={(v) => put({ startImage: { prompt: v, refs: s.startImage?.refs ?? s.refs } })}
                  />
                </Field>
              )}
              <Field label="Continuidade">
                <TextField area rows={2} value={s.continuityNote} onSave={(continuityNote) => put({ continuityNote })} />
              </Field>
            </fieldset>
          )}
          <div hidden={tab !== 2}>
            <ShotChat s={s} />
          </div>
        </div>
      )}
    </article>
  )
}
export function ShotsStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [openId, setOpenId] = useState<string | null>(null)
  const total = p.shots.reduce((a, s) => a + s.duration, 0)
  const dialog = useStore((s) => s.dialog)
  const [error, setError] = useState('')
  const unfinished = !!p.pendingPlan || !!p.continuation
  async function generate() {
    if (
      !p.continuation &&
      p.shots.some((s) => s.status === 'todo' && !s.startFrame && s.origin !== 'manual') &&
      !(await dialog({
        title: 'Gerar novos planos?',
        message:
          'O Diretor pode substituir os planos de IA sem mídia. Planos manuais, quadros enviados e vídeos ficam preservados. Esta consulta usa créditos.',
        confirmLabel: 'Gerar com IA',
      }))
    )
      return
    setError('')
    if (!(await flushEdits(p.id))) return
    const st = useStudio.getState()
    st.setBusy('Diretor planejando')
    try {
      const { project } = await call<{ project: Project }>('POST', '/projects/' + p.id + '/director/shots', {})
      if (useStudio.getState().projectId === p.id) st.set(project)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao planejar')
      await st.refresh()
    } finally {
      st.setBusy(null)
    }
  }
  async function addManual() {
    await run('Adicionando', 'POST', '/shots', { refs: [], frameMode: 'none' })
    const after = useStudio.getState().project
    if (after?.id === p.id && after.shots.length > p.shots.length) setOpenId(after.shots.at(-1)?.id ?? null)
  }
  const rn = p.reviewNotes as { issues?: { shot: number; severity: string; problem: string; fix: string }[]; summary?: string; ok?: boolean }
  const issues = rn.issues ?? []
  const high = p.lint.filter((x) => x.severity === 'alta').length
  const durationIssues = p.lint.some((x) => x.code === 'duration')
  const starts = p.shots.reduce<number[]>(
    (a, x) => {
      a.push(a[a.length - 1] + x.duration)
      return a
    },
    [0],
  )
  const hasPlans = !!p.shots.length
  const missing = p.shots.filter((s) => !s.prompt.trim())
  const go = (id: string) => {
    setOpenId(id)
    if (openId === id) document.querySelector('.plan-row.selected')?.scrollIntoView({ block: 'start' })
  }
  return (
    <div className="st-stack">
      <StaleNotice p={p} which="shots" />
      <div className="st-actions">
        <button
          className={'btn ' + (hasPlans && !p.continuation ? 'btn--soft' : 'btn--primary')}
          disabled={!!busy || !p.script.trim() || !!p.pendingPlan}
          onClick={generate}
        >
          <Spin on={busy === 'Diretor planejando'} /> <Sparkles size={15} />{' '}
          {p.continuation ? 'Continuar com o Diretor' : hasPlans ? 'Replanejar com o Diretor' : 'Gerar planos com o Diretor'}
        </button>
        <button className="btn" disabled={!!busy} onClick={addManual}>
          <Plus size={15} />
          Adicionar plano
        </button>
        {hasPlans && (
          <button
            className="btn"
            disabled={!!busy}
            onClick={() => run('Diretor revisando', 'POST', '/director/shotsReview')}
            title="Revisão de continuidade · Usa créditos do Diretor"
          >
            <Spin on={busy === 'Diretor revisando'} /> <ShieldCheck size={15} /> Revisão do Diretor
          </button>
        )}
      </div>
      {!hasPlans && (
        <section className="plan-intro">
          <Clapperboard size={29} />
          <h3>Divida o roteiro em planos</h3>
          <p>
            O Diretor lê o roteiro e a Bíblia e propõe lotes de até quatro planos por consulta. Cada plano define uma ação, a câmera e a duração de um
            trecho do vídeo.
          </p>
          <small>Consultas usam créditos. Adicionar e editar à mão é gratuito.</small>
          {!p.script.trim() && (
            <button className="btn" onClick={() => useStudio.getState().setStage('script')}>
              Escrever roteiro
            </button>
          )}
        </section>
      )}
      {!p.script.trim() && <Notice>Escreva ou cole seu roteiro para usar o Diretor.</Notice>}
      {error && (
        <div role="alert">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {busy === 'Diretor planejando' && (
        <div role="status">
          <Notice>O Diretor está lendo o roteiro e a bíblia para planejar as cenas…</Notice>
        </div>
      )}
      {p.continuation && (
        <Notice tone="warn">
          {p.shots.length} planos na lista · {total}s de {p.idea.targetSeconds}s. O roteiro ainda não terminou. Continue com o Diretor ou conclua
          manualmente.
        </Notice>
      )}

      {p.pendingPlan && (
        <Notice tone="warn">
          Há {p.pendingPlan.shots.length} planos antigos salvos em separado. Confira as cenas antes de usar.
          {p.pendingPlan.shots.map((s) => (
            <p key={s.id}>
              {s.title} · {s.duration}s
            </p>
          ))}
          <button className="btn" disabled={!!busy} onClick={() => run('Recuperando', 'POST', '/adopt-plan')}>
            Adicionar à lista sem gerar
          </button>
          <button
            className="btn"
            disabled={!!busy}
            onClick={async () => {
              if (await dialog({ title: 'Descartar lote salvo?', message: 'Os planos visíveis continuam no projeto.', confirmLabel: 'Descartar' }))
                await run('Descartando', 'POST', '/discard-plan')
            }}
          >
            Descartar lote
          </button>
        </Notice>
      )}
      {p.continuation && (
        <button className="btn" disabled={!!busy} onClick={() => run('Finalizando', 'POST', '/discard-plan')}>
          Concluir planejamento manualmente
        </button>
      )}
      {p.shotNotes && p.shotNotes.length > 3 && <Notice>{p.shotNotes}</Notice>}

      {hasPlans && (
        <>
          <SequenceChat p={p} alerts={p.lint.length + issues.length} />
          <Sequence p={p} selected={openId} onSelect={go} target={p.idea.targetSeconds} />
          <div className="plan-check">
            {p.lint.length ? (
              <details open={high > 0}>
                <summary className={high ? 'bad' : ''}>
                  {high ? high + ' alerta(s) grave(s) · ' : ''}
                  {p.lint.length} ponto(s) para revisar
                </summary>
                <LintList issues={p.lint} onOpen={go} />
                {durationIssues && (
                  <button className="btn btn--sm btn--soft" disabled={!!busy} onClick={() => run('Ajustando', 'POST', '/shots/fit')}>
                    <Ruler size={14} />
                    Ajustar durações e tempos dos prompts ao modelo
                  </button>
                )}
              </details>
            ) : (
              <span className="okc">
                <CheckCircle2 size={15} />
                Continuidade verificada
              </span>
            )}
            <span>
              Vídeos em {p.budget.resolution} · {p.estimate.priceUnknown ? 'Preço indisponível' : '≈ ' + usd(p.estimate.videosAll)}
            </span>
          </div>
        </>
      )}
      {(rn.summary || issues.length > 0) && (
        <div className="st-review">
          <strong>{issues.length ? 'Revisão do Diretor · pontos de atenção' : 'Revisão do Diretor · continuidade OK'}</strong>
          <p>{rn.summary}</p>
          {issues.map((x, k) => (
            <div key={k} className={`st-issue ${x.severity}`}>
              <b>Plano {x.shot}</b> · {x.problem} <em>→ {x.fix}</em>
            </div>
          ))}
        </div>
      )}

      {hasPlans && (
        <div className="plan-list">
          {p.shots.map((s, i) => (
            <ShotCard key={s.id} p={p} s={s} i={i} start={starts[i]} open={openId === s.id} setOpen={(v) => setOpenId(v ? s.id : null)} />
          ))}
        </div>
      )}
      {missing.length > 0 && (
        <Notice tone="warn">
          Preencha o prompt de vídeo de cada plano antes de aprovar.{' '}
          <button className="st-linkbtn" onClick={() => go(missing[0].id)}>
            Ir ao primeiro sem prompt
          </button>
        </Notice>
      )}
      <StageFooter
        stage={high ? 'Corrija os alertas graves' : hasPlans ? 'Consultas ao Diretor usam créditos.' : 'Aguardando planos'}
        next="Imagens"
        disabled={!hasPlans || unfinished || !!busy || high > 0 || !!missing.length}
        onApprove={async () => {
          if ((await run('Salvando', 'PUT', '/fields', { approved: { shots: true } }))?.approved.shots) useStudio.getState().setStage('images')
        }}
      />
    </div>
  )
}
