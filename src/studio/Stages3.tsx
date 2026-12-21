import { FilmReport } from './FilmReport'
import './produce.css'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Music,
  Palette,
  Plus,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Video,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { downloadUrl, fileUrl, useStudio, type EditCard, type EditClip, type EditPlan, type LookPreset, type Project, type TrailerCut } from './api'
import { Field, Notice, Spin, StageFooter, TextField, usd, useApi, flushEdits } from './ui'
import { Sequence, shotImage, timecode } from './Sequence'
import './finishing.css'
const dl = downloadUrl

// ---------------- 8. Edição ----------------
/** Capa do player: a thumb pronta, senão o primeiro quadro do filme (evita o player preto do cartão de título). */
function filmPoster(p: Project): string | undefined {
  if (p.outputs.thumb) return fileUrl(p, p.outputs.thumb.file, p.outputs.thumb.at)
  const first = p.shots.find((s) => s.startFrame || s.lastFrame)
  return first ? fileUrl(p, first.startFrame ?? first.lastFrame) : undefined
}

function defaultPlan(p: Project): EditPlan {
  return {
    clips: p.shots.map((s) => ({ shotId: s.id, from: 0, to: null, transition: 'cut', transitionSec: 0.6 })),
    titleCard: null,
    endCard: null,
    fade: 0.6,
    music: { mood: '', volume: 0.25 },
    look: { preset: 'none', film: true, grain: false, vignette: false, letterbox: false },
    matchColor: true,
    burnSubtitles: false,
    notes: '',
  }
}

/** O plano salvo + planos criados depois dele (o servidor faz o mesmo na hora de montar). */
function currentPlan(p: Project): { plan: EditPlan; added: number } {
  const base = p.editPlan ?? defaultPlan(p)
  const ids = new Set(p.shots.map((s) => s.id))
  const clips = base.clips.filter((c) => ids.has(c.shotId))
  const have = new Set(clips.map((c) => c.shotId))
  const extra = p.shots
    .filter((s) => !have.has(s.id))
    .map((s) => ({ shotId: s.id, from: 0, to: null, transition: 'cut' as const, transitionSec: 0.6 }))
  // planos salvos antes da 1.0 não têm acabamento; os de antes da 1.2 continuam sem a película
  const plan = { ...defaultPlan(p), ...base, look: { ...defaultPlan(p).look, ...base.look, film: !!base.look?.film } }
  return { plan: { ...plan, clips: [...clips, ...extra] }, added: p.editPlan ? extra.length : 0 }
}

const looks: [LookPreset, string, string][] = [
  ['none', 'Original', 'none'],
  ['cinema', 'Cinema', 'contrast(1.08) saturate(0.92) sepia(0.12)'],
  ['warm', 'Quente', 'sepia(0.3) saturate(1.15)'],
  ['cold', 'Frio', 'hue-rotate(12deg) saturate(0.85) brightness(0.97)'],
  ['noir', 'Preto e branco', 'grayscale(1) contrast(1.2)'],
  ['dream', 'Sonho', 'brightness(1.08) contrast(0.92) saturate(0.95)'],
]

function CardEditor({ label, card, onChange }: { label: string; card: EditCard | null; onChange: (c: Partial<EditCard> | null) => void }) {
  return (
    <div className="st-cardbox">
      <label className="st-check">
        <input
          type="checkbox"
          checked={!!card}
          onChange={(e) =>
            onChange(e.target.checked ? { text: label === 'Cartela de abertura' ? 'Título do filme' : 'Fim', sub: '', seconds: 3 } : null)
          }
        />{' '}
        <b>{label}</b>
      </label>
      {card && (
        <div className="st-grid">
          <Field label="Texto">
            <TextField value={card.text} onSave={(v) => onChange({ text: v })} />
          </Field>
          <Field label="Linha menor">
            <TextField value={card.sub} onSave={(v) => onChange({ sub: v })} />
          </Field>
          <Field label="Duração (s)">
            <input
              type="number"
              min={1.5}
              max={6}
              step={0.5}
              defaultValue={card.seconds}
              onBlur={(e) => {
                if (Number(e.target.value) !== card.seconds) onChange({ seconds: Number(e.target.value) })
              }}
            />
          </Field>
        </div>
      )}
    </div>
  )
}

function Slider({
  label,
  value,
  max,
  step,
  onChange,
  percent = false,
}: {
  label: string
  value: number
  max: number
  step: number
  onChange: (n: number) => void
  percent?: boolean
}) {
  const [n, setN] = useState(value)
  const last = useRef(value)
  const commit = () => {
    if (last.current !== n) {
      last.current = n
      onChange(n)
    }
  }
  return (
    <Field label={label + ' · ' + (percent ? Math.round(n * 100) + '%' : n.toLocaleString('pt-BR') + 's')}>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={n}
        onChange={(e) => setN(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </Field>
  )
}

export function EditStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [res, setRes] = useState(p.outputs.film?.resolution ?? '1080p')
  const [selected, select] = useState<string>()
  const [view, setView] = useState<'clip' | 'film'>(p.outputs.film ? 'film' : 'clip')
  const [editing, setEditing] = useState(false)
  const toast = useStore((s) => s.toast)
  const dialog = useStore((s) => s.dialog)
  const go = useStudio((s) => s.setStage)
  const player = useRef<HTMLVideoElement>(null)
  const film = p.outputs.film
  const ready = p.shots.length > 0 && p.shots.every((x) => x.clip)
  const { plan, added } = currentPlan(p)
  const clips = plan.clips
  const cut = clips.find((c) => c.shotId === selected) ?? clips[0]
  const index = clips.indexOf(cut)
  const shot = p.shots.find((x) => x.id === cut?.shotId)
  const notes = p.shots.filter((x) => x.postNotes?.trim())
  const items = clips.map((c) => {
    const shot = p.shots.find((s) => s.id === c.shotId)!
    const duration = shot.clipDuration ?? shot.duration
    return { shot, duration: Math.max(0, Math.min(c.to ?? duration, duration) - c.from) }
  })
  const seconds = shot?.clipDuration ?? shot?.duration ?? 0
  const previous = clips[index - 1]
  const continuous = shot?.frameMode === 'prev_last' && !!previous && p.shots[p.shots.indexOf(shot) - 1]?.id === previous.shotId && !shot.stale
  const showFilm = !!film && view === 'film'
  const choose = (id: string) => {
    select(id)
    setView('clip')
  }
  function savePlan(changes: Partial<EditPlan> | ((now: EditPlan) => Partial<EditPlan>)) {
    setEditing(true)
    return run('Salvando', 'PUT', '/fields', (latest: Project) => {
      const now = currentPlan(latest).plan
      return { editPlan: { ...now, ...(typeof changes === 'function' ? changes(now) : changes) } }
    })
  }
  function changeCard(key: 'titleCard' | 'endCard', patch: Partial<EditCard> | null) {
    return savePlan((now) => ({ [key]: patch ? { ...now[key], ...patch } : null }))
  }
  function changeClip(changes: Partial<EditClip>) {
    return savePlan((now) => ({ clips: now.clips.map((c) => (c.shotId === cut.shotId ? { ...c, ...changes } : c)) }))
  }
  async function move(d: number) {
    const dest = index + d
    if (dest < 0 || dest >= clips.length) return
    select(cut.shotId)
    await savePlan((now) => {
      const list = [...now.clips]
      ;[list[index], list[dest]] = [list[dest], list[index]]
      return { clips: list }
    })
  }
  async function build() {
    if (!(await flushEdits(p.id))) return
    if (await run('Montando o filme', 'POST', '/make/film', { resolution: res })) {
      setEditing(false)
      setView('film')
    }
  }
  async function generate() {
    if (
      p.editPlan &&
      !(await dialog({
        title: 'Substituir a montagem?',
        message: 'O Editor vai propor novos cortes, transições e cartelas. A consulta usa créditos e substitui os ajustes da linha do tempo.',
        confirmLabel: 'Pedir nova montagem',
      }))
    )
      return
    if (await run('Editor pensando', 'POST', '/director/editPlan')) {
      setEditing(true)
      setView('clip')
      select(undefined)
    }
  }
  function trim(side: 'from' | 'to', input: HTMLInputElement) {
    const value = input.value === '' && side === 'to' ? null : Number(input.value)
    if (value === cut[side]) return
    const a = side === 'from' ? (value ?? 0) : cut.from
    const b = side === 'to' ? (value ?? seconds) : (cut.to ?? seconds)
    if (a < 0 || b > seconds + 0.001 || b - a <= 0.3) {
      toast('Escolha um trecho de mais de 0,3 s dentro do vídeo.', 'error')
      input.value = String(cut[side] ?? '')
      return
    }
    void changeClip({ [side]: value })
    if (player.current && Number.isFinite(player.current.duration)) {
      player.current.pause()
      player.current.currentTime = side === 'from' ? a : Math.max(0, b - 0.05)
    }
  }
  if (!shot)
    return (
      <div className="work-empty">
        <Scissors size={28} />
        <h3>Monte seu curta</h3>
        <p>Crie planos para organizar os cortes e preparar a montagem.</p>
        <button className="btn" onClick={() => go('shots')}>
          Abrir Planos <ArrowRight size={15} />
        </button>
      </div>
    )
  const frame = shotImage(p, shot)
  return (
    <div className="st-stack">
      <div className="st-banner edit-banner">
        <button className="btn btn--soft" disabled={!!busy || !ready} onClick={generate}>
          {busy === 'Editor pensando' ? <Spin on /> : <Sparkles size={15} />}
          {p.editPlan ? 'Replanejar com IA' : 'Sugerir montagem com IA'}
        </button>
        <div className="st-actions">
          <select value={res} aria-label="Resolução da montagem" onChange={(e) => setRes(e.target.value)}>
            <option value="1080p">1080p · final</option>
            <option value="720p">720p · mais rápido</option>
            <option value="480p">480p · rascunho</option>
          </select>
          <button className="btn btn--primary" disabled={!!busy || !ready} onClick={build}>
            {busy === 'Montando o filme' ? <Spin on /> : <Clapperboard size={15} />}
            {film ? 'Montar de novo' : 'Montar filme'}
          </button>
        </div>
      </div>
      <p className="stage-note">A sugestão do Editor usa créditos. Cortes manuais e montagem local são gratuitos.</p>
      {!ready && (
        <Notice tone="warn">
          Gere os vídeos pendentes para montar o filme.{' '}
          <button className="st-linkbtn" onClick={() => go('videos')}>
            Abrir Vídeos
          </button>
        </Notice>
      )}
      {added > 0 && <Notice>Novos planos foram incluídos no fim da sequência. Confira a ordem antes de montar.</Notice>}
      {!!film && (
        <div className="st-banner">
          <div className="plan-tabs">
            <button aria-pressed={!showFilm} onClick={() => setView('clip')}>
              <Scissors size={15} />
              Editar planos
            </button>
            <button aria-pressed={showFilm} onClick={() => setView('film')}>
              <Film size={15} />
              Última montagem
            </button>
          </div>
          <div className="st-actions">
            <a className="btn btn--sm" href={dl(p, film.file)} download>
              <Download size={14} />
              Baixar filme
            </a>
            {p.outputs.subtitles && (
              <a className="btn btn--sm" href={dl(p, p.outputs.subtitles.file)} download title="Confira a sincronia antes de publicar.">
                <Subtitles size={15} />
                Legendas SRT
              </a>
            )}
          </div>
        </div>
      )}
      {!!film && editing && <Notice tone="warn">A montagem baixada ainda não inclui suas alterações. Use “Montar de novo” para atualizar.</Notice>}
      {showFilm ? (
        <div className="edit-result">
          <video controls key={film.at} poster={filmPoster(p)} src={fileUrl(p, film.file, film.at)} />
          <div className="monitor-foot">
            <Film size={14} />
            <b>{timecode(film.duration ?? 0)}</b>
            <small>
              {film.resolution} · {p.idea.aspect}
            </small>
          </div>
        </div>
      ) : (
        <div className="board edit-monitor">
          <div className="board-screen">
            <div className="board-player">
              {shot.clip ? (
                <video
                  controls
                  key={shot.clip}
                  ref={player}
                  preload="metadata"
                  poster={frame}
                  src={fileUrl(p, shot.clip, shot.clipAt ?? 1)}
                  onLoadedMetadata={(e) => {
                    if (cut.from) e.currentTarget.currentTime = cut.from
                  }}
                  onPlay={(e) => {
                    if (e.currentTarget.currentTime < cut.from || e.currentTarget.currentTime >= (cut.to ?? seconds))
                      e.currentTarget.currentTime = cut.from
                  }}
                  onTimeUpdate={(e) => {
                    if (!e.currentTarget.paused && cut.to != null && e.currentTarget.currentTime >= cut.to) e.currentTarget.pause()
                  }}
                />
              ) : frame ? (
                <img src={frame} alt={shot.title} />
              ) : (
                <div className="blank-frame">
                  <Video size={28} />
                  Vídeo pendente
                </div>
              )}
            </div>
            <div className="monitor-foot">
              <Scissors size={14} />
              <b>{timecode(cut.from)}</b>–<b>{timecode(cut.to ?? seconds)}</b>
              <small>Original · {timecode(seconds)}</small>
            </div>
          </div>
          <fieldset className="clip-form" disabled={!!busy}>
            <div className="board-heading">
              <span className="tag-line">
                Posição {index + 1} / {clips.length}
              </span>
              <div className="st-actions">
                <button
                  className="icon-btn"
                  title="Mover para a esquerda"
                  aria-label="Mover para a esquerda"
                  disabled={index === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowLeft size={15} />
                </button>
                <button
                  className="icon-btn"
                  title="Mover para a direita"
                  aria-label="Mover para a direita"
                  disabled={index === clips.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
            <strong>{shot.title}</strong>
            <div className="trim-rail" aria-hidden="true">
              <span style={{ left: (cut.from / seconds) * 100 + '%', width: (items[index].duration / seconds) * 100 + '%' }} />
            </div>
            <div className="trim-inputs" key={shot.id}>
              <Field label="Entrada (s)">
                <input
                  type="number"
                  min={0}
                  max={seconds}
                  step={0.1}
                  key={'in' + cut.from}
                  defaultValue={cut.from}
                  onBlur={(e) => trim('from', e.target)}
                />
              </Field>
              <Field label="Saída (s)">
                <input
                  type="number"
                  min={0}
                  max={seconds}
                  step={0.1}
                  key={'out' + cut.to}
                  defaultValue={cut.to ?? ''}
                  placeholder="Fim"
                  onBlur={(e) => trim('to', e.target)}
                />
              </Field>
            </div>
            {index > 0 &&
              (shot.frameMode === 'prev_last' ? (
                <span className="seam-label">
                  <Link2 size={15} />
                  {continuous ? 'Corte contínuo' : 'Corte seco · confira a ordem'}
                </span>
              ) : (
                <>
                  <Field label="Transição de entrada">
                    <select value={cut.transition} onChange={(e) => changeClip({ transition: e.target.value as EditClip['transition'] })}>
                      <option value="cut">Corte seco</option>
                      <option value="dissolve">Fusão</option>
                      <option value="fade">Fade para preto</option>
                    </select>
                  </Field>
                  {cut.transition !== 'cut' && (
                    <Field label="Tempo da transição (s)">
                      <input
                        key={shot.id + cut.transitionSec}
                        type="number"
                        step={0.1}
                        min={cut.transition === 'fade' ? 0.8 : 0.2}
                        max={1.5}
                        defaultValue={cut.transition === 'fade' ? Math.max(0.8, cut.transitionSec) : cut.transitionSec}
                        onBlur={(e) =>
                          changeClip({ transitionSec: Math.max(cut.transition === 'fade' ? 0.8 : 0.2, Math.min(1.5, Number(e.target.value))) })
                        }
                      />
                    </Field>
                  )}
                </>
              ))}
            <button className="btn btn--sm" disabled={!cut.from && cut.to === null} onClick={() => changeClip({ from: 0, to: null })}>
              Restaurar duração
            </button>
          </fieldset>
        </div>
      )}
      {showFilm && <FilmReport p={p} />}
      <Sequence p={p} label="Linha do tempo" items={items} selected={showFilm ? null : shot.id} onSelect={choose} showImages />
      <p className="stage-note">Duração dos trechos antes das cartelas e transições. Selecione um plano para ajustar o corte.</p>
      {plan.notes && <Notice>{plan.notes}</Notice>}
      <section className="edit-settings">
        <fieldset className="st-card" disabled={!!busy}>
          <h3>
            <Music size={16} />
            Trilha e fades
          </h3>
          <div className="st-actions">
            {p.outputs.music ? <audio controls preload="metadata" src={fileUrl(p, p.outputs.music, 1)} aria-label="Trilha do filme" /> : <small>Sem trilha</small>}
            <button className="btn btn--sm" onClick={() => go('sound')}>
              <Music size={14} />
              {p.outputs.music ? 'Trocar em Som' : 'Compor ou enviar em Som'}
            </button>
          </div>
          <Slider
            key={'fade' + plan.fade}
            label="Fade de entrada e saída"
            value={plan.fade}
            max={2}
            step={0.1}
            onChange={(fade) => savePlan({ fade })}
          />
          <Slider
            key={'volume' + plan.music.volume}
            label="Volume da trilha"
            value={plan.music.volume}
            max={1}
            step={0.05}
            percent
            onChange={(volume) => savePlan((now) => ({ music: { ...now.music, volume } }))}
          />
          {plan.music.mood && <small>Clima sugerido · {plan.music.mood}</small>}
        </fieldset>
        <fieldset className="st-card" disabled={!!busy}>
          <h3>
            <Palette size={16} />
            Acabamento
          </h3>
          <div className="finish-looks" role="group" aria-label="Cor do filme">
            {looks.map(([id, label, filter]) => (
              <button key={id} type="button" aria-pressed={plan.look.preset === id} onClick={() => savePlan((now) => ({ look: { ...now.look, preset: id } }))}>
                {frame ? <img src={frame} alt="" style={{ filter }} /> : <i style={{ filter }} />}
                <span>{label}</span>
              </button>
            ))}
          </div>
          <small>Prévia aproximada. A cor exata aparece ao montar.</small>
          <div className="produce-options">
            {(
              [
                ['film', 'Acabamento de cinema (cor, brilho e grão de película)'],
                ['letterbox', 'Tarjas de cinema (2.39:1)'],
                ['grain', 'Só grão simples'],
                ['vignette', 'Bordas escurecidas'],
              ] as const
            ).map(([key, label]) => (
              <label className="st-check" key={key} hidden={(key === 'letterbox' && p.idea.aspect === '9:16') || (key === 'grain' && plan.look.film)}>
                <input type="checkbox" checked={plan.look[key]} onChange={(e) => savePlan((now) => ({ look: { ...now.look, [key]: e.target.checked } }))} /> {label}
              </label>
            ))}
            <label className="st-check">
              <input type="checkbox" checked={plan.matchColor} onChange={(e) => savePlan({ matchColor: e.target.checked })} /> Igualar luz e cor dos planos da mesma cena
            </label>
            <label className="st-check">
              <input type="checkbox" checked={plan.burnSubtitles} onChange={(e) => savePlan({ burnSubtitles: e.target.checked })} /> Legendas gravadas no vídeo
            </label>
          </div>
        </fieldset>
        <fieldset className="st-card" disabled={!!busy}>
          <h3>
            <Type size={16} />
            Títulos e créditos
          </h3>
          <CardEditor label="Cartela de abertura" card={plan.titleCard} onChange={(patch) => changeCard('titleCard', patch)} />
          <CardEditor label="Cartela final" card={plan.endCard} onChange={(patch) => changeCard('endCard', patch)} />
        </fieldset>
      </section>
      {notes.length > 0 && (
        <details className="editor-notes">
          <summary>Notas de pós-produção do Diretor</summary>
          <ul>
            {notes.map((x) => (
              <li key={x.id}>
                <b>{x.title}</b> · {x.postNotes}
              </li>
            ))}
          </ul>
        </details>
      )}
      <StageFooter
        stage={film ? 'Montagem disponível' : 'Arquivo final em MP4'}
        next="Publicação"
        label="Ir para publicação"
        onApprove={() => go('publish')}
      />
    </div>
  )
}
/**
 * Escreve o título por cima da thumbnail (no navegador, com a fonte do app) e devolve um JPG 1280x720.
 * A IA não escreve texto direito, então o texto entra aqui, nítido e legível no celular.
 */
async function renderThumbText(src: string, text: string, pos: 'left' | 'center' | 'bottom'): Promise<string> {
  const img = new Image()
  img.src = src
  await img.decode()
  const W = 1280
  const H = 720
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const g = cv.getContext('2d')!
  const k = Math.max(W / img.width, H / img.height)
  g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k)
  const t = text.trim().toUpperCase()
  if (!t) return cv.toDataURL('image/jpeg', 0.92)
  // véu escuro do lado do texto, para ler em qualquer imagem
  const grad =
    pos === 'left'
      ? g.createLinearGradient(0, 0, W * 0.75, 0)
      : pos === 'bottom'
        ? g.createLinearGradient(0, H, 0, H * 0.35)
        : g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.6)
  grad.addColorStop(0, 'rgba(0,0,0,0.72)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, W, H)
  try {
    await document.fonts.load('900 100px "Inter Variable"')
  } catch {
    /* usa a fonte do sistema */
  }
  const maxW = pos === 'left' ? W * 0.52 : W * 0.86
  let size = 150
  let lines: string[] = []
  const wrap = () => {
    g.font = `900 ${size}px "Inter Variable", Inter, "Segoe UI", system-ui, sans-serif`
    lines = []
    let cur = ''
    for (const w of t.split(/\s+/)) {
      const tt = cur ? `${cur} ${w}` : w
      if (g.measureText(tt).width > maxW && cur) {
        lines.push(cur)
        cur = w
      } else cur = tt
    }
    if (cur) lines.push(cur)
  }
  for (wrap(); size > 48 && (lines.length > 3 || lines.some((l) => g.measureText(l).width > maxW)); wrap()) size -= 6
  const lh = size * 1.02
  const blockH = lines.length * lh
  const x = pos === 'left' ? W * 0.06 : W / 2
  let y = pos === 'bottom' ? H - H * 0.08 - blockH + size * 0.82 : (H - blockH) / 2 + size * 0.82
  g.textAlign = pos === 'left' ? 'left' : 'center'
  g.lineJoin = 'round'
  for (const l of lines) {
    g.lineWidth = Math.max(8, size * 0.12)
    g.strokeStyle = 'rgba(0,0,0,0.9)'
    g.shadowColor = 'rgba(0,0,0,0.6)'
    g.shadowBlur = 18
    g.strokeText(l, x, y)
    g.shadowBlur = 0
    g.fillStyle = '#ffffff'
    g.fillText(l, x, y)
    y += lh
  }
  return cv.toDataURL('image/jpeg', 0.92)
}

function ThumbCard({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const settings = useStudio((s) => s.settings)
  const y = p.publish
  const { act } = useApi()
  const [mode, setMode] = useState<'ai' | 'frame'>('frame')
  const [draft, setText] = useState<string>()
  const text = draft ?? (p.outputs.thumb?.text || y.thumbText || '')
  const [pos, setPos] = useState<'left' | 'center' | 'bottom'>('left')
  const put = (patch: Partial<Project['publish']>) => run('Salvando', 'PUT', '/fields', { publish: patch })
  const frames = [
    ...p.shots.flatMap((s, i) => [
      s.startFrame ? { rel: s.startFrame, label: `Plano ${i + 1} · início` } : null,
      s.lastFrame ? { rel: s.lastFrame, label: `Plano ${i + 1} · fim` } : null,
    ]),
    ...p.refs.map((r) => (r.image ? { rel: r.image, label: r.code } : null)),
  ].filter(Boolean) as { rel: string; label: string }[]
  async function applyText(t: string) {
    if (!p.outputs.thumb?.base) return
    const dataUrl = await renderThumbText(fileUrl(p, p.outputs.thumb.base, p.outputs.thumb.at), t, pos)
    await run('Escrevendo na thumbnail', 'POST', '/make/thumb-text', { dataUrl, text: t })
  }
  return (
    <div className="st-card">
      <h3>
        <ImageIcon size={16} />
        Capa do vídeo
      </h3>
      <div className="mp-bar">
        <button className={`mp-tab ${mode === 'frame' ? 'on' : ''}`} onClick={() => setMode('frame')}>
          <ImageIcon size={13} /> Usar um quadro do filme (grátis)
        </button>
        <button className={`mp-tab ${mode === 'ai' ? 'on' : ''}`} onClick={() => setMode('ai')}>
          <Sparkles size={13} /> Gerar com IA (≈ {usd(settings?.imageCostUsd ?? 0.04)})
        </button>
      </div>
      {mode === 'ai' ? (
        <>
          <Field label="Prompt (inglês)" hint="Um assunto grande, emoção forte, alto contraste. Adicione o título depois.">
            <TextField area rows={3} value={y.thumbPrompt} onSave={(v) => put({ thumbPrompt: v })} />
          </Field>
          <div className="st-field">
            <span>Referências usadas</span>
            <div className="st-chips">
              {p.refs.map((r) => (
                <button
                  key={r.code}
                  className={`st-chip pick ${y.thumbRefs?.includes(r.code) ? 'on' : ''}`}
                  onClick={() =>
                    put({ thumbRefs: y.thumbRefs?.includes(r.code) ? y.thumbRefs.filter((c) => c !== r.code) : [...(y.thumbRefs ?? []), r.code] })
                  }
                >
                  {r.code}
                </button>
              ))}
            </div>
          </div>
          {!p.budget.approvedAt && <small>Aprove o orçamento de produção para usar IA.</small>}
          <div className="st-actions">
            <button
              className="btn btn--primary"
              disabled={!!busy || !p.budget.approvedAt}
              onClick={async () => {
                if (!(await flushEdits(p.id))) return
                if (!useStudio.getState().project?.publish.thumbPrompt?.trim()) {
                  useStore.getState().toast('Descreva a imagem antes de gerar.', 'error')
                  return
                }
                await run('Gerando thumbnail', 'POST', '/make/thumb', {})
              }}
              data-tip={p.budget.approvedAt ? '' : 'Aprove o orçamento de produção'}
            >
              <Spin on={busy === 'Gerando thumbnail'} /> <ImageIcon size={15} /> {p.outputs.thumb ? 'Gerar outra capa' : 'Gerar capa'}
            </button>
          </div>
        </>
      ) : (
        <div className="st-frames">
          {frames.length ? (
            frames.map((f) => (
              <button
                key={f.label}
                className="st-frame"
                disabled={!!busy}
                onClick={() => run('Fazendo a thumbnail', 'POST', '/make/thumb-frame', { rel: f.rel })}
                title="Usar este quadro"
              >
                <img src={fileUrl(p, f.rel, 1)} alt="" loading="lazy" />
                <small>{f.label}</small>
              </button>
            ))
          ) : (
            <small>Gere imagens ou vídeos para aproveitar um quadro aqui.</small>
          )}
        </div>
      )}
      {p.outputs.thumb && (
        <>
          <div className="st-thumbwrap">
            <img className="st-thumb" src={fileUrl(p, p.outputs.thumb.file, p.outputs.thumb.at)} alt="Thumbnail" />
            <img className="st-thumb-sm" src={fileUrl(p, p.outputs.thumb.file, p.outputs.thumb.at)} alt="" data-tip="Assim ela aparece no celular" />
          </div>
          <div className="st-grid">
            <Field label="Título da capa (opcional)" hint="Prefira duas a quatro palavras.">
              <input value={text} maxLength={40} onChange={(e) => setText(e.target.value)} placeholder="EX.: A ÚLTIMA LUZ" />
            </Field>
            <Field label="Posição">
              <select value={pos} onChange={(e) => setPos(e.target.value as typeof pos)}>
                <option value="left">Esquerda</option>
                <option value="center">Centro</option>
                <option value="bottom">Embaixo</option>
              </select>
            </Field>
          </div>
          <div className="st-actions">
            <button
              className="btn btn--soft"
              disabled={!!busy || !p.outputs.thumb.base}
              onClick={() => act('Aplicando título', () => applyText(text))}
            >
              <Type size={14} /> {text.trim() ? 'Aplicar título' : 'Sem título'}
            </button>
            <a className="btn" href={dl(p, p.outputs.thumb.file)}>
              <Download size={14} /> Baixar JPG (1280x720)
            </a>
          </div>
        </>
      )}
    </div>
  )
}

function TrailerCard({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const y = p.publish
  const plan: TrailerCut[] = y.trailerPlan ?? []
  const put = (trailerPlan: TrailerCut[]) => run('Salvando', 'PUT', '/fields', { publish: { trailerPlan } })
  const set = (i: number, patch: Partial<TrailerCut>) =>
    run('Salvando', 'PUT', '/fields', (latest: Project) => ({
      publish: { trailerPlan: latest.publish.trailerPlan.map((x, k) => (k === i ? { ...x, ...patch } : x)) },
    }))
  const total = plan.reduce((a, c) => a + Math.max(0, c.to - c.from), 0)
  const invalid = plan.some((c) => {
    const x = p.shots.find((s) => s.id === c.shotId)
    return x && c.to > (x.clipDuration ?? x.duration) + 0.01
  })
  const ready = !invalid && plan.length > 0 && plan.every((c) => p.shots.find((s) => s.id === c.shotId)?.clip)
  async function build() {
    await run('Montando o trailer', 'POST', '/make/trailer', {})
  }
  return (
    <div className="st-card">
      <h3>
        <Clapperboard size={16} />
        Trailer
      </h3>
      <p className="st-sub">
        Escolha os trechos do vídeo. A montagem usa a trilha do filme e termina com o título do curta. Trechos selecionados · {timecode(total)}
      </p>
      <div className="st-trailer">
        {plan.map((c, i) => (
          <div key={`${c.shotId}-${i}`} className="st-cut">
            <select value={c.shotId} onChange={(e) => set(i, { shotId: e.target.value })} aria-label="Plano do corte">
              {p.shots.map((s, k) => (
                <option key={s.id} value={s.id}>
                  Plano {k + 1} · {s.title}
                </option>
              ))}
            </select>
            <span>de</span>
            <input
              aria-label={'Entrada do corte ' + (i + 1)}
              type="number"
              min={0}
              step={0.5}
              key={'in' + c.from}
              defaultValue={c.from}
              onBlur={(e) => {
                if (Number(e.target.value) !== c.from) set(i, { from: Number(e.target.value) || 0 })
              }}
            />
            <span>a</span>
            <input
              aria-label={'Saída do corte ' + (i + 1)}
              type="number"
              min={0}
              step={0.5}
              key={'out' + c.to}
              defaultValue={c.to}
              onBlur={(e) => {
                if (Number(e.target.value) !== c.to) set(i, { to: Number(e.target.value) || c.from + 2 })
              }}
            />
            <span>s</span>
            <button className="icon-btn" aria-label="Tirar corte" onClick={() => put(plan.filter((_, k) => k !== i))}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        {p.shots.length > 0 && plan.length < 16 && (
          <button className="btn btn--sm btn--ghost" onClick={() => put([...plan, { shotId: p.shots[0].id, from: 0, to: 2 }])}>
            <Plus size={13} /> Adicionar corte
          </button>
        )}
      </div>
      <div className="st-actions">
        {invalid && <small className="bad">Ajuste os cortes que excedem a duração do vídeo.</small>}
        {!ready && !invalid && <small>Inclua um trecho de um vídeo já gerado.</small>}
        <button className="btn btn--primary" disabled={!!busy || !ready} onClick={build}>
          <Spin on={busy === 'Montando o trailer'} /> <Clapperboard size={15} /> {p.outputs.trailer ? 'Montar de novo' : 'Montar trailer'}
        </button>
        {p.outputs.trailer && (
          <a className="btn" href={dl(p, p.outputs.trailer.file)}>
            <Download size={14} /> Baixar trailer
          </a>
        )}
      </div>
      {p.outputs.trailer && (
        <video
          className="st-final-v"
          src={fileUrl(p, p.outputs.trailer.file, p.outputs.trailer.at)}
          controls
          preload="metadata"
          poster={filmPoster(p)}
        />
      )}
    </div>
  )
}

export function PublishStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const toast = useStore((s) => s.toast)
  const dialog = useStore((s) => s.dialog)
  const go = useStudio((s) => s.setStage)
  const [tab, select] = useState(0)
  const y = p.publish
  const o = p.outputs
  const put = (publish: Partial<Project['publish']>) => run('Salvando', 'PUT', '/fields', { publish })
  const downloads = [
    { item: o.film, label: 'Filme', ext: 'MP4', icon: Film },
    { item: o.subtitles, label: 'Legendas', ext: 'SRT', icon: Subtitles },
    { item: o.thumb, label: 'Capa', ext: 'JPG', icon: ImageIcon },
    { item: o.trailer, label: 'Trailer', ext: 'MP4', icon: Clapperboard },
    { item: o.youtube, label: 'Textos', ext: 'TXT', icon: FileText },
  ]
  const tabs = [
    { label: 'YouTube', icon: FileText, ready: !!y.youtubeTitle },
    { label: 'Capa', icon: ImageIcon, ready: !!o.thumb },
    { label: 'Trailer', icon: Clapperboard, ready: !!o.trailer },
  ]
  async function textAction(action: 'copy' | 'save') {
    if (!(await flushEdits(p.id))) return
    const current = useStudio.getState().project?.publish
    if (!current?.youtubeTitle.trim()) {
      toast('Preencha o título para continuar.', 'error')
      return
    }
    if (action === 'save') return run('Salvando', 'POST', '/make/youtube')
    try {
      await navigator.clipboard.writeText([current.youtubeTitle, current.description, current.hashtags].filter(Boolean).join('\n\n'))
      toast('Título e descrição copiados.', 'success')
    } catch {
      toast('Não foi possível copiar. Você também pode salvar como TXT.', 'error')
    }
  }
  async function generate() {
    if (!(await flushEdits(p.id))) return
    const current = useStudio.getState().project?.publish
    if (
      current &&
      Object.values(current).some((x) => x?.length) &&
      !(await dialog({
        title: 'Atualizar o pacote de publicação?',
        message:
          'O Diretor substituirá textos, instruções da capa e cortes do trailer. A consulta usa créditos. Os arquivos exportados serão mantidos.',
        confirmLabel: 'Gerar pacote',
      }))
    )
      return
    if (await run('Diretor escrevendo', 'POST', '/director/publish')) select(0)
  }
  return (
    <div className="st-stack">
      <section className="exports">
        <div className="queue-header">
          <h3>Arquivos do curta</h3>
          <span>
            {usd(p.spent)} registrados{p.budget.limit ? ' de ' + usd(p.budget.limit) : ''}
          </span>
        </div>
        <div className="export-files">
          {downloads.map(({ item, label, ext, icon: Icon }, i) =>
            item ? (
              <a key={label} href={dl(p, item.file)} download title={'Baixar ' + label + ' · ' + new Date(item.at).toLocaleString('pt-BR')}>
                <Icon size={18} />
                <span>
                  {label}
                  <small>{ext}</small>
                </span>
                <Download size={15} />
              </a>
            ) : (
              <button
                key={label}
                title={i <= 1 ? 'Abrir edição' : 'Preparar ' + label}
                onClick={() => (i <= 1 ? go('edit') : select(i === 4 ? 0 : i - 1))}
              >
                <Icon size={18} />
                <span>
                  {label}
                  <small>{i === 1 ? 'Opcional' : 'Preparar'}</small>
                </span>
              </button>
            ),
          )}
        </div>
        <p>Baixe os arquivos para publicar na plataforma de sua escolha. O app não envia o curta automaticamente.</p>
      </section>
      {!o.film && (
        <Notice>
          O filme ainda não foi montado.{' '}
          <button className="st-linkbtn" onClick={() => go('edit')}>
            Ir para Edição
          </button>
        </Notice>
      )}
      <div className="st-banner">
        <div className="plan-tabs publish-tabs">
          {tabs.map(({ label, icon: Icon, ready }, i) => (
            <button key={label} aria-pressed={i === tab} onClick={() => select(i)}>
              <Icon size={15} />
              {label}
              {ready && <CheckCircle2 size={13} className="okc" />}
            </button>
          ))}
        </div>
        <button className="btn btn--soft" disabled={!!busy || !p.shots.length} onClick={generate}>
          {busy === 'Diretor escrevendo' ? <Spin on /> : <Sparkles size={15} />}
          {y.youtubeTitle ? 'Refazer pacote com o Diretor' : 'Gerar pacote com o Diretor'}
        </button>
      </div>
      <p className="stage-note">O pacote inclui textos, sugestão de capa e cortes para o trailer. A consulta ao Diretor usa créditos.</p>
      {tab === 0 && (
        <section className="st-card">
          <div className="st-banner">
            <h3>
              <FileText size={16} />
              Textos para o YouTube
            </h3>
            <div className="st-actions">
              <button className="btn btn--sm" disabled={!!busy} onClick={() => textAction('copy')}>
                <Copy size={14} />
                Copiar título e descrição
              </button>
              <button className="btn btn--sm" disabled={!!busy} onClick={() => textAction('save')}>
                Salvar TXT
              </button>
            </div>
          </div>
          <Field label={'Título · ' + (y.youtubeTitle ?? '').length + '/100'}>
            <TextField
              value={y.youtubeTitle}
              onSave={(youtubeTitle) => put({ youtubeTitle })}
              placeholder="Como seu curta vai aparecer no YouTube?"
            />
          </Field>
          <Field label="Descrição">
            <TextField
              area
              rows={5}
              value={y.description}
              onSave={(description) => put({ description })}
              placeholder="Sinopse, créditos e informações de produção"
            />
          </Field>
          <div className="st-grid">
            <Field label="Tags separadas por vírgula">
              <TextField
                value={(y.tags ?? []).join(', ')}
                onSave={(v) =>
                  put({
                    tags: v
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                }
              />
            </Field>
            <Field label="Hashtags">
              <TextField value={y.hashtags} onSave={(hashtags) => put({ hashtags })} />
            </Field>
          </div>
          <Field label="Comentário fixado">
            <TextField value={y.pinnedComment} onSave={(pinnedComment) => put({ pinnedComment })} />
          </Field>
          <small>Antes de publicar, confira a sincronia das legendas e as opções de divulgação de conteúdo sintético no YouTube Studio.</small>
        </section>
      )}
      <div hidden={tab !== 1}>
        <ThumbCard p={p} />
      </div>
      {tab === 2 && <TrailerCard p={p} />}
    </div>
  )
}
