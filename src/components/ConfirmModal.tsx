import { bindDialog } from '../lib/dialog'
import { AlertTriangle, Coins, X } from 'lucide-react'
import { formatUsd } from '../lib/hooks'
import { useStore } from '../lib/store'

export function ConfirmModal() {
  const req = useStore((s) => s.confirmReq)
  if (!req) return null
  const b = req.budget
  const after = b && b.total != null ? b.today + b.total : null
  const todayPct = b && b.daily > 0 ? Math.min(100, (b.today / b.daily) * 100) : 0
  const runPct = b && b.total != null && b.daily > 0 ? Math.min(100 - todayPct, (b.total / b.daily) * 100) : 0
  const over = b && after != null && after > b.daily
  return (
    <div className="modal-backdrop" onMouseDown={() => req.resolve(false)}>
      <div className="modal confirm" onMouseDown={(e) => e.stopPropagation()} ref={bindDialog} role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <header>
          <h2 id="confirm-title">
            <Coins size={18} /> {req.title}
          </h2>
          <button className="icon-btn" onClick={() => req.resolve(false)} aria-label="Cancelar">
            <X size={16} />
          </button>
        </header>
        <div className="confirm__list">
          {req.lines.map((l, i) => (
            <div key={i} className="confirm__row">
              <div>
                <strong>{l.label}</strong>
                <small>{l.detail}</small>
              </div>
              <span className="cost">{l.cost}</span>
            </div>
          ))}
        </div>
        <div className="confirm__total">
          <span>Custo estimado</span>
          <strong>{req.total}</strong>
        </div>
        {b && (
          <div className="budget" aria-label="Orçamento do dia">
            <div className="budget__bar">
              <i className="budget__today" style={{ width: `${todayPct}%` }} />
              <i className={`budget__run ${over ? 'over' : ''}`} style={{ width: `${runPct}%` }} />
            </div>
            <div className="budget__text">
              <span>
                Hoje {formatUsd(b.today)}
                {after != null && <> → depois deste pedido <b className={over ? 'bad' : ''}>{formatUsd(after)}</b></>}
              </span>
              <span>limite {formatUsd(b.daily)}</span>
            </div>
          </div>
        )}
        {req.notes.map((n, i) => (
          <p key={i} className="notice notice--warn">
            <AlertTriangle size={14} /> <span>{n}</span>
          </p>
        ))}
        <p className="hint">O valor é uma estimativa. Depois de enviado, o vídeo não pode ser cancelado na OpenRouter.</p>
        <div className="modal-actions end">
          <button data-initial-focus data-dialog-close className="btn btn--ghost" onClick={() => req.resolve(false)}>
            Cancelar
          </button>
          <button
            className="btn btn--primary btn--lg"
            onClick={(e) => {
              ;(e.currentTarget as HTMLButtonElement).disabled = true
              req.resolve(true)
            }}
          >
            {req.confirmLabel} · {req.total}
          </button>
        </div>
      </div>
    </div>
  )
}
