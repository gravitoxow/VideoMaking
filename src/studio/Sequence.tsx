import { useEffect, useRef } from 'react'
import { Film, Link2, Mic, TriangleAlert } from 'lucide-react'
import { fileUrl, type Project, type Shot } from './api'
import './sequence.css'

export function timecode(seconds: number) {
  const t = Math.max(0, Math.round(seconds * 10))
  return [Math.floor(t / 600), Math.floor(t / 10) % 60].map((n) => String(n).padStart(2, '0')).join(':') + (t % 10 ? ',' + (t % 10) : '')
}

/** Only use an image from this shot or the exact preceding frame used as input. */
export function shotImage(p: Project, s: Shot) {
  const previous = p.shots[p.shots.findIndex((x) => x.id === s.id) - 1]
  if (s.frameMode === 'start_image' && s.startFrame) return fileUrl(p, s.startFrame, 1)
  if (s.frameMode === 'prev_last' && previous?.lastFrame) return fileUrl(p, previous.lastFrame, previous.lastFrameAt ?? 1)
  if (s.lastFrame) return fileUrl(p, s.lastFrame, s.lastFrameAt ?? 1)
}

export function Sequence({
  p,
  items,
  selected,
  onSelect,
  label = 'Sequência',
  target,
  showImages = false,
}: {
  p: Project
  items?: { shot: Shot; duration: number }[]
  selected?: string | null
  onSelect: (id: string) => void
  label?: string
  target?: number
  showImages?: boolean
}) {
  const rail = useRef<HTMLDivElement>(null)
  const segments = items ?? p.shots.map((shot) => ({ shot, duration: shot.duration }))
  const sum = segments.reduce((n, x) => n + x.duration, 0)
  const offsets = segments.reduce<number[]>(
    (a, item) => {
      a.push(a[a.length - 1] + item.duration)
      return a
    },
    [0],
  )
  useEffect(() => {
    const el = rail.current
    const current = el?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    if (!el || !current) return
    if (current.offsetLeft < el.scrollLeft) el.scrollLeft = current.offsetLeft
    else if (current.offsetLeft + current.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollLeft = current.offsetLeft + current.offsetWidth - el.clientWidth
  }, [selected, items?.length])
  if (!segments.length) return null
  return (
    <section className="sequence" aria-label={label}>
      <div className="seq-meta">
        <Film size={15} />
        <strong>{label}</strong>
        <span>
          {segments.length} {segments.length === 1 ? 'plano' : 'planos'}
        </span>
        <span className="seq-total">
          <b>{timecode(sum)}</b>
          {target != null && <> / {timecode(target)} de meta</>}
        </span>
      </div>
      <div className="seq-rail" ref={rail}>
        {segments.map(({ shot: s, duration }, i) => {
          const url = showImages && shotImage(p, s)
          const alert = s.status === 'error' || p.lint.some((x) => x.id === s.id && x.severity === 'alta')
          return (
            <button
              key={s.id}
              style={{ flexGrow: duration }}
              className={'segment ' + (alert ? 'error' : s.status)}
              aria-pressed={s.id === selected}
              onClick={() => onSelect(s.id)}
              title={s.title + ' · ' + timecode(offsets[i]) + ' – ' + timecode(offsets[i + 1])}
              aria-label={'Selecionar plano ' + (i + 1) + ' · ' + s.title + ' · ' + duration.toLocaleString('pt-BR') + 's'}
            >
              <small>{timecode(offsets[i])}</small>
              <span className="segment-block">
                {url && <img src={url} alt="" loading="lazy" />}
                <span>
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  {alert ? <TriangleAlert size={13} /> : s.frameMode === 'prev_last' ? <Link2 size={13} /> : s.audio ? <Mic size={12} /> : null}
                  <em>{duration.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}s</em>
                </span>
                <strong>{s.title}</strong>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
