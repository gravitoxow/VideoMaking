import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../lib/store'
import { call, STAGES, useStudio, type LintIssue, type Project } from './api'

/** Roda uma ação do Estúdio mostrando "ocupado" e avisando erros em português. */
export function useAct() {
  const busy = useStudio((s) => s.busy)
  const setBusy = useStudio((s) => s.setBusy)
  const toast = useStore((s) => s.toast)
  async function act<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label)
    try {
      return await fn()
    } catch (e) {
      await useStudio
        .getState()
        .refresh()
        .catch(() => {})
      toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return { busy, act }
}

// Um clique pode tirar o foco de um campo e disparar uma geração no mesmo instante.
// Grave as alterações locais em ordem e só então permita a ação que usa esses dados.
type Save = () => Promise<Project>
const pending = new Map<string, Promise<Project | undefined>>()
const failed = new Map<string, Save[]>()

async function enqueue(id: string, save: Save) {
  const previous = pending.get(id)
  const attempt = async () => {
    if (!failed.has(id)) {
      try {
        return await save()
      } catch (e) {
        failed.set(id, [])
        useStore.getState().toast('Não foi possível salvar. ' + (e instanceof Error ? e.message : String(e)), 'error')
      }
    }
    // Uma edição posterior pode depender da anterior. Repetir só as gravações locais,
    // na ordem original, nunca um pedido de geração ou uma cobrança.
    failed.get(id)!.push(save)
    return undefined
  }
  const saved = previous ? previous.then(attempt) : attempt()
  pending.set(id, saved)
  if (useStudio.getState().projectId === id) useStudio.setState({ saving: true })
  const result = await saved
  if (pending.get(id) === saved) {
    pending.delete(id)
    if (useStudio.getState().projectId === id) useStudio.setState({ saving: false, saveFailed: failed.has(id) })
  }
  return result
}

export function retryEdits(id: string) {
  if (pending.has(id)) return
  const edits = failed.get(id) ?? []
  failed.delete(id)
  for (const edit of edits) void enqueue(id, edit)
}

export async function discardEdits(id: string) {
  if (pending.has(id) || useStudio.getState().projectId !== id) return
  const current = await call<Project>('GET', '/projects/' + id)
  if (pending.has(id) || useStudio.getState().projectId !== id) return
  failed.delete(id)
  await useStudio.getState().open(id, current)
}

export async function flushEdits(id: string) {
  while (pending.has(id)) if (!(await pending.get(id))) return false
  const state = useStudio.getState()
  return id === state.projectId && !state.saveFailed && !failed.has(id)
}

export function useApi() {
  const project = useStudio((s) => s.project)
  const { busy: local, act } = useAct()
  const busy = local ?? project?.busy ?? null
  const id = project?.id
  const run = async (label: string, method: string, path: string, body?: unknown) => {
    if (!id) return
    const send = async () => {
      // A fila pode já ter alterado a montagem quando esta edição começar.
      const latest = useStudio.getState().project
      const payload = typeof body === 'function' ? body(latest?.id === id ? latest : project) : body
      const r = await call<Project | { project: Project }>(method, '/projects/' + id + path, payload)
      const updated = 'project' in r ? r.project : r
      const state = useStudio.getState()
      if (state.projectId === id && (state.project?.updatedAt ?? 0) <= updated.updatedAt) state.set(updated)
      return updated
    }
    if (method === 'PUT') {
      const result = await enqueue(id, send)
      return useStudio.getState().projectId === id ? result : undefined
    }
    return act(label, async () => {
      if (path !== '/pause' && !(await flushEdits(id))) return
      const result = await send()
      return useStudio.getState().projectId === id ? result : undefined
    })
  }
  return { busy, run, act }
}

export function Spin({ on }: { on: boolean }) {
  return on ? <Loader2 size={14} className="spin" /> : null
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`st-field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

/** Campo que guarda no servidor ao sair (blur). */
export function TextField({
  value,
  onSave,
  area,
  rows = 4,
  placeholder,
  mono,
}: {
  value: string
  onSave: (v: string) => void
  area?: boolean
  rows?: number
  placeholder?: string
  mono?: boolean
}) {
  const [v, setV] = useState(value)
  const dirty = useRef(false)
  const submitted = useRef(value)
  useEffect(() => {
    // Uma resposta anterior a Ctrl+S não pode apagar o que foi digitado depois.
    if (!dirty.current) {
      setV(value)
      submitted.current = value
    }
  }, [value])
  function commit() {
    if (!dirty.current) return
    dirty.current = false
    if (v === submitted.current) return
    submitted.current = v
    onSave(v)
  }
  const common = {
    value: v,
    placeholder,
    className: mono ? 'mono' : undefined,
    onChange: (e: { target: { value: string } }) => {
      dirty.current = true
      setV(e.target.value)
    },
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        commit()
      }
    },
  }
  return area ? <textarea rows={rows} {...common} /> : <input {...common} />
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode }) {
  return <div className={`st-notice ${tone}`}>{children}</div>
}

const SEV = { alta: 'Grave', media: 'Atenção', baixa: 'Dica' } as const

/** Lista de problemas da checagem automática (grátis, sem IA). */
export function LintList({ issues, onOpen, empty }: { issues: LintIssue[]; onOpen?: (id: string) => void; empty?: ReactNode }) {
  if (!issues.length) return empty ? <div className="st-lint ok">{empty}</div> : null
  return (
    <div className="st-lint">
      {issues.map((x, k) => (
        <div key={`${x.code}-${x.id}-${k}`} className={`st-issue ${x.severity}`}>
          <span className={`st-sev ${x.severity}`}>{SEV[x.severity]}</span>
          <div>
            {x.shot > 0 && onOpen && x.id ? (
              <button className="st-linkbtn" onClick={() => x.id && onOpen?.(x.id)}>
                Plano {x.shot}
              </button>
            ) : (
              <b>{x.shot > 0 ? 'Plano ' + x.shot : 'Projeto'}</b>
            )}{' '}
            · {x.problem} <em>→ {x.fix}</em>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Aviso de etapa desatualizada (ex.: o roteiro mudou depois da bíblia), com botão para dispensar. */
export function StaleNotice({ p, which }: { p: Project; which: 'bible' | 'shots' }) {
  const { run } = useApi()
  const msg = p.stale?.[which]
  if (!msg) return null
  return (
    <Notice tone="warn">
      <div className="st-banner">
        <span>{msg}</span>
        <button className="btn btn--sm" onClick={() => run('Salvando', 'PUT', '/fields', { dismissStale: which })}>
          Já conferi
        </button>
      </div>
    </Notice>
  )
}

export const usd = (n: number | null | undefined) =>
  n == null ? '—' : 'US$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(n) >= 1 || n === 0 ? 2 : Math.abs(n) < 0.01 ? 8 : 4 })

export function StageFooter({
  stage,
  label,
  onApprove,
  disabled,
  next,
}: {
  stage: string
  label?: string
  onApprove: () => void
  disabled?: boolean
  next: string
}) {
  const step = useStudio((s) => s.stage)
  // na produção completa o botão principal é o Continuar do painel
  const producing = useStudio((s) => !!s.project?.production && !s.project.production.finishedAt)
  const previous = STAGES[STAGES.findIndex((s) => s.id === step) - 1]
  return (
    <div className="st-footer">
      {previous && (
        <button className="btn btn--ghost" onClick={() => useStudio.getState().setStage(previous.id)}>
          <ArrowLeft size={15} /> {previous.label}
        </button>
      )}
      <span>{stage}</span>
      <button className={'btn' + (producing ? '' : ' btn--primary')} onClick={onApprove} disabled={disabled}>
        {label ?? `Aprovar e ir para ${next}`} <ArrowRight size={15} />
      </button>
    </div>
  )
}
