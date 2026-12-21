import { bindDialog } from '../lib/dialog'
import { AlertTriangle, HelpCircle } from 'lucide-react'
import { useStore } from '../lib/store'

/** Janela de confirmação simples (substitui o confirm() feio do navegador). */
export function Dialog() {
  const req = useStore((s) => s.dialogReq)
  if (!req) return null
  return (
    <div className="modal-backdrop" onMouseDown={() => req.resolve(false)}>
      <div className={`modal ${req.detail ? '' : 'modal--sm'}`} onMouseDown={(e) => e.stopPropagation()} ref={bindDialog} role="alertdialog" aria-modal="true" aria-labelledby="dlg-title">
        <div className="dialog__head">
          <span className={`dialog__icon ${req.danger ? 'danger' : ''}`}>{req.danger ? <AlertTriangle size={18} /> : <HelpCircle size={18} />}</span>
          <div>
            <h2 id="dlg-title">{req.title}</h2>
            <p className="hint">{req.message}</p>
          </div>
        </div>
        {req.detail && (
          <pre className="dialog__detail" tabIndex={0}>
            {req.detail}
          </pre>
        )}
        <div className="modal-actions end">
          <button data-initial-focus data-dialog-close className="btn btn--ghost" onClick={() => req.resolve(false)}>
            {req.cancelLabel ?? 'Cancelar'}
          </button>
          <button className={`btn ${req.danger ? 'btn--danger-solid' : 'btn--primary'}`} onClick={() => req.resolve(true)}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
