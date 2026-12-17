import { Loader2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../lib/store'
import { call, useStudio, type LintIssue, type Project } from './api'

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
      await useStudio.getState().refresh().catch(()=>{})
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
  const { busy: local, act } = useAct()
  // ocupado aqui OU no servidor (outra janela, piloto automático, o app reabriu no meio do Diretor)
  const busy = local ?? project?.busy ?? null
  const id = project?.id
  const run = (label: string, method: string, path: string, body?: unknown) =>
    act(label, async () => {
      const r = await call<Project | { project: Project }>(method, `/projects/${id}${path}`, body)
      if(useStudio.getState().projectId===id) set('project' in r ? r.project : r)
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
            {x.shot > 0 ? (
              <button className="st-linkbtn" onClick={() => x.id && onOpen?.(x.id)}>
                Bloco {x.shot}
              </button>
            ) : (
              <b>Projeto</b>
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

export const usd = (n: number | null | undefined) => (n == null ? '—' : 'US$ '+n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:n!==0&&Math.abs(n)<0.01?8:2}))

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
