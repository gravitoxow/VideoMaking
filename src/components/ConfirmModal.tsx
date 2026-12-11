import { Coins, X } from 'lucide-react'
import { useStore } from '../lib/store'

export function ConfirmModal() {
  const req = useStore((s) => s.confirmReq)
  if (!req) return null
  return (
    <div className="modal-backdrop" onMouseDown={() => req.resolve(false)}>
      <div className="modal confirm" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <header>
          <h2>
            <Coins size={18} /> {req.title}
          </h2>
          <button className="icon-btn" onClick={() => req.resolve(false)}>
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
        {req.notes.map((n, i) => (
          <p key={i} className="hint">
            {n}
          </p>
        ))}
        <div className="modal-actions end">
          <button className="btn btn--ghost" onClick={() => req.resolve(false)}>
            Cancelar
          </button>
          <button className="btn btn--primary" onClick={(e) => {
            ;(e.currentTarget as HTMLButtonElement).disabled = true
            req.resolve(true)
          }}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
