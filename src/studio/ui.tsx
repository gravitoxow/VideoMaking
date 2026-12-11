import { Loader2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../lib/store'
import { call, useStudio, type Project } from './api'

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
      toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return { busy, act }
}

/** Chamada à API que atualiza o projeto aberto com a resposta. */
export function useApi() {
  const project = useStudio((s) => s.project)
  const set = useStudio((s) => s.set)
  const { busy, act } = useAct()
  const id = project?.id
  const run = (label: string, method: string, path: string, body?: unknown) =>
    act(label, async () => {
      const r = await call<Project | { project: Project }>(method, `/projects/${id}${path}`, body)
      set('project' in r ? r.project : r)
    })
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
export function TextField({ value, onSave, area, rows = 4, placeholder, mono }: { value: string; onSave: (v: string) => void; area?: boolean; rows?: number; placeholder?: string; mono?: boolean }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const common = {
    value: v,
    placeholder,
    className: mono ? 'mono' : undefined,
    onChange: (e: { target: { value: string } }) => setV(e.target.value),
    onBlur: () => v !== value && onSave(v),
  }
  return area ? <textarea rows={rows} {...common} /> : <input {...common} />
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode }) {
  return <div className={`st-notice ${tone}`}>{children}</div>
}

export const usd = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(2)}`)

export function StageFooter({ stage, label, onApprove, disabled, next }: { stage: string; label?: string; onApprove: () => void; disabled?: boolean; next: string }) {
  return (
    <div className="st-footer">
      <span>{stage}</span>
      <button className="btn btn--primary" onClick={onApprove} disabled={disabled}>
        {label ?? `Aprovar e ir para ${next}`}
      </button>
    </div>
  )
}
