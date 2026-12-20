/** React 19 callback ref. Each dialog suspends only the controls it covered.
 * Nested confirmations return focus to the same window and control. */
let current: HTMLElement | null = null
const controls = 'button, a[href], input, select, textarea, summary, video[controls], audio[controls], [tabindex]'
export function bindDialog(element: HTMLElement | null) {
  if (!element) return
  const previous = current
  const trigger = document.activeElement
  current = element
  const blocked: HTMLElement[] = []
  let layer = element
  while (layer.parentElement && layer.parentElement.id !== 'root') {
    for (const other of layer.parentElement.children) {
      if (!(other instanceof HTMLElement) || other === layer || other.inert || other.matches('.toasts,.gallery-scrim')) continue
      other.inert = true
      blocked.push(other)
    }
    layer = layer.parentElement
  }
  const candidates = () =>
    [...element.querySelectorAll<HTMLElement>(controls)].filter(
      (node) => !node.matches(':disabled,[hidden]') && node.tabIndex >= 0 && node.getClientRects().length > 0 && !node.closest('[inert]'),
    )
  const focus = (node?: HTMLElement | null) => node?.focus({ preventScroll: true })
  const initial = () => focus(element.querySelector<HTMLElement>('[data-initial-focus]') ?? candidates()[0])
  if (!element.contains(document.activeElement)) initial()

  function keys(e: KeyboardEvent) {
    if (current !== element || e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      element?.querySelector<HTMLButtonElement>('[data-dialog-close]')?.click()
      return
    }
    if (e.key !== 'Tab') return
    const items = candidates()
    const n = items.indexOf(document.activeElement as HTMLElement)
    if (n < 0 || (!e.shiftKey && n === items.length - 1) || (e.shiftKey && n === 0)) {
      e.preventDefault()
      focus(e.shiftKey ? items.at(-1) : items[0])
    }
  }
  window.addEventListener('keydown', keys, true)
  return () => {
    window.removeEventListener('keydown', keys, true)
    for (const node of blocked) node.inert = false
    if (current === element) {
      current = previous?.isConnected ? previous : null
      if (trigger instanceof HTMLElement && trigger.isConnected) focus(trigger)
    }
  }
}
