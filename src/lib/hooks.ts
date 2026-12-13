import { useEffect, useState, type RefObject } from 'react'
import { mediaObjectUrl } from './media'

export function useMediaUrl(mediaId?: string, fallback?: string) {
  const [url, setUrl] = useState<string | undefined>(undefined)
  useEffect(() => {
    let alive = true
    if (!mediaId) {
      setUrl(undefined)
      return
    }
    mediaObjectUrl(mediaId).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [mediaId])
  return mediaId ? url : fallback
}

export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [active, ms])
  return now
}

export function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

export function formatUsd(v?: number | null) {
  if (v == null) return '—'
  return v > 0 && v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`
}

/** Chama `fn` quando a tecla Esc é apertada (enquanto `active`). */
export function useEscape(fn: () => void, active = true) {
  useEffect(() => {
    if (!active) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fn()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [fn, active])
}

/** Chama `fn` ao clicar fora do elemento (enquanto `active`). */
export function useOutsideClick(ref: RefObject<HTMLElement | null>, fn: () => void, active = true) {
  useEffect(() => {
    if (!active) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) fn()
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [ref, fn, active])
}

/** Data e hora no formato brasileiro curto. */
export function formatDate(ts: number | string) {
  return new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}
