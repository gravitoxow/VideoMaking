import { useEffect, useState, type RefObject } from 'react'
import { mediaObjectUrl } from './media'

export function useMediaUrl(mediaId?: string, fallback?: string) {
  const [media, setMedia] = useState<{ id: string; url?: string }>()
  useEffect(() => {
    let alive = true
    if (!mediaId) return
    mediaObjectUrl(mediaId).then((url) => alive && setMedia({ id: mediaId, url }))
    return () => {
      alive = false
    }
  }, [mediaId])
  return mediaId ? (media?.id === mediaId ? media.url : undefined) : fallback
}

export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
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
  return 'US$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: v !== 0 && Math.abs(v) < 0.01 ? 8 : 4 })
}

/** Chama a função ao clicar fora do elemento (enquanto `active`). */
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
