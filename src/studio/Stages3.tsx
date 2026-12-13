import { CheckCircle2, Clapperboard, Copy, Download, Image as ImageIcon, Link2, Music, Plus, Scissors, Sparkles, Subtitles, Trash2, Type } from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { downloadUrl, fileUrl, readFileAsDataUrl, useStudio, type EditCard, type EditClip, type EditPlan, type Project, type TrailerCut } from './api'
import { TextModelPicker } from './ModelPicker'
import { Field, Notice, Spin, TextField, usd, useApi } from './ui'

const dl = downloadUrl

// ---------------- 7. Edição ----------------
/** Capa do player: a thumb pronta, senão o primeiro quadro do filme (evita o player preto do cartão de título). */
function filmPoster(p: Project): string | undefined {
  if (p.outputs.thumb) return fileUrl(p, p.outputs.thumb.file, p.outputs.thumb.at)
  const first = p.shots.find((s) => s.startFrame || s.lastFrame)
  return first ? fileUrl(p, first.startFrame ?? first.lastFrame) : undefined
}

function defaultPlan(p: Project): EditPlan {
  return { clips: p.shots.map((s) => ({ shotId: s.id, from: 0, to: null, transition: 'cut', transitionSec: 0.6 })), titleCard: null, endCard: null, fade: 0.6, music: { mood: '', volume: 0.25 }, notes: '' }
}

/** O plano salvo + blocos criados depois dele (o servidor faz o mesmo na hora de montar). */
function currentPlan(p: Project): { plan: EditPlan; added: number } {
  const base = p.editPlan ?? defaultPlan(p)
  const ids = new Set(p.shots.map((s) => s.id))
  const clips = base.clips.filter((c) => ids.has(c.shotId))
  const have = new Set(clips.map((c) => c.shotId))
  const extra = p.shots.filter((s) => !have.has(s.id)).map((s) => ({ shotId: s.id, from: 0, to: null, transition: 'cut' as const, transitionSec: 0.6 }))
  return { plan: { ...base, clips: [...clips, ...extra] }, added: p.editPlan ? extra.length : 0 }
}

/** Desenha uma cartela (título/créditos) num canvas e devolve um PNG em data URL. */
function renderCard(c: EditCard, aspect: string): string {
  const vertical = aspect === '9:16'
  const W = vertical ? 720 : 1280
  const H = vertical ? 1280 : 720
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const g = cv.getContext('2d')!
  const bg = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, Math.max(W, H) * 0.7)
  bg.addColorStop(0, '#1a1730')
  bg.addColorStop(1, '#05060a')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  g.textAlign = 'center'
  g.fillStyle = '#ffffff'
  const wrap = (txt: string, size: number, y: number, color: string, maxW: number) => {
    g.font = `600 ${size}px Inter, "Segoe UI", system-ui, sans-serif`
    g.fillStyle = color
    const words = txt.split(' ')
    const lines: string[] = []
    let cur = ''
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w
      if (g.measureText(t).width > maxW && cur) {
        lines.push(cur)
        cur = w
      } else cur = t
    }
    if (cur) lines.push(cur)
    lines.forEach((l, k) => g.fillText(l, W / 2, y + k * size * 1.2))
    return lines.length * size * 1.2
  }
  const titleSize = vertical ? 64 : 84
  const h1 = wrap(c.text, titleSize, H / 2 - (c.sub ? 20 : -titleSize / 3), '#ffffff', W * 0.82)
  if (c.sub) wrap(c.sub, vertical ? 30 : 36, H / 2 - 20 + h1 + 24, '#a3abc0', W * 0.8)
  return cv.toDataURL('image/png')
}

function CardEditor({ label, card, onChange }: { label: string; card: EditCard | null; onChange: (c: EditCard | null) => void }) {
  return (
    <div className="st-cardbox">
      <label className="st-check">
        <input type="checkbox" checked={!!card} onChange={(e) => onChange(e.target.checked ? { text: label === 'Cartela de abertura' ? 'Título do filme' : 'Fim', sub: '', seconds: 3 } : null)} /> <b>{label}</b>
      </label>
      {card && (
        <div className="st-grid">
          <Field label="Texto">
            <TextField value={card.text} onSave={(v) => onChange({ ...card, text: v })} />
          </Field>
          <Field label="Linha menor">
            <TextField value={card.sub} onSave={(v) => onChange({ ...card, sub: v })} />
          </Field>
          <Field label="Duração (s)">
            <input type="number" min={1.5} max={6} step={0.5} defaultValue={card.seconds} onBlur={(e) => onChange({ ...card, seconds: Number(e.target.value) })} />
          </Field>
        </div>
      )}
    </div>
  )
}

export function EditStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [res, setRes] = useState('720p')
  const [picker, setPicker] = useState(false)
  const music = useRef<HTMLInputElement>(null)
  const roles = useStudio((s) => s.roles)
  const models = useStudio((s) => s.models)
  const settings = useStudio((s) => s.settings)
  const ready = p.shots.length > 0 && p.shots.every((s) => s.clip)
  const { plan, added } = currentPlan(p)
  const savePlan = (patch: Partial<EditPlan>) => run('Salvando', 'PUT', '/fields', { editPlan: { ...plan, ...patch } })
  const setClip = (i: number, patch: Partial<EditClip>) => savePlan({ clips: plan.clips.map((c, k) => (k === i ? { ...c, ...patch } : c)) })
  const move = (i: number, d: number) => {
    const l = [...plan.clips]
    const j = i + d
    if (j < 0 || j >= l.length) return
    ;[l[i], l[j]] = [l[j], l[i]]
    savePlan({ clips: l })
  }
  const editorName = models.find((m) => m.id === (settings?.editorModel || roles?.editor))?.name ?? (settings?.editorModel || roles?.editor || '…')
  const notes = p.shots.map((s, i) => ({ i, s })).filter((x) => x.s.postNotes.trim())
  async function build() {
    const cards: Record<string, string> = {}
    if (plan.titleCard) cards.title = renderCard(plan.titleCard, p.idea.aspect)
    if (plan.endCard) cards.end = renderCard(plan.endCard, p.idea.aspect)
    await run('Montando o filme', 'POST', '/make/film', { cards, resolution: res, fade: plan.fade, musicVolume: plan.music.volume })
  }
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Editor do filme</h3>
        <p className="st-sub">Um modelo de texto faz o papel de editor: lê a shot list e decide a ordem, os cortes, as transições, as cartelas e o clima da trilha. O ffmpeg (embutido no app) executa o plano. Você pode ajustar tudo abaixo.</p>
        <div className="st-actions">
          <button className="st-modelchip" onClick={() => setPicker(true)}>
            <Scissors size={14} /> Editor: <b>{editorName}</b> <em>trocar</em>
          </button>
          <button className="btn btn--soft" disabled={!!busy || !ready} onClick={() => run('Editor pensando', 'POST', '/director/editPlan')}>
            <Spin on={busy === 'Editor pensando'} /> <Sparkles size={15} /> {p.editPlan ? 'Pedir outro plano' : 'Pedir plano de montagem'}
          </button>
        </div>
        {!ready && <Notice tone="warn">Faltam vídeos: gere todos os blocos na etapa Vídeos.</Notice>}
        {added > 0 && <Notice tone="warn">{added} bloco(s) criado(s) depois do plano entraram no fim da linha do tempo. Peça outro plano ou ajuste a ordem.</Notice>}
        {plan.notes && <Notice>{plan.notes}</Notice>}
      </div>

      <div className="st-card">
        <h3>Linha do tempo</h3>
        <div className="st-timeline">
          {plan.clips.map((c, i) => {
            const n = p.shots.findIndex((x) => x.id === c.shotId)
            const s = p.shots[n]
            if (!s) return null
            const prev = plan.clips[i - 1] && p.shots.find((x) => x.id === plan.clips[i - 1].shotId)
            const seam = s.frameMode === 'prev_last' && prev && p.shots[n - 1] === prev && !s.stale
            return (
              <div key={c.shotId} className="st-tl">
                {i > 0 && (
                  <div className="st-tl__tr">
                    {seam ? (
                      <span className="st-seam" data-tip="O bloco anterior termina exatamente no quadro em que este começa: emenda sem pulo, feita sozinha.">
                        <Link2 size={12} /> emenda contínua no quadro exato
                      </span>
                    ) : (
                      <select value={c.transition} onChange={(e) => setClip(i, { transition: e.target.value as EditClip['transition'] })} aria-label="Transição">
                        <option value="cut">Corte seco</option>
                        <option value="dissolve">Dissolver (fusão)</option>
                        <option value="fade">Fade para preto</option>
                      </select>
                    )}
                  </div>
                )}
                <div className="st-tl__clip">
                  <div className="st-tl__pic">{s.lastFrame ? <img src={fileUrl(p, s.lastFrame)} alt="" /> : null}</div>
                  <div className="st-tl__info">
                    <strong>
                      {n + 1}. {s.title}
                    </strong>
                    <small>
                      {Math.round((s.clipDuration ?? s.duration) * 10) / 10}s{s.dialogue ? ' · tem fala (vai para as legendas)' : ''}
                    </small>
                  </div>
                  <label>
                    de <input type="number" min={0} step={0.5} defaultValue={c.from} onBlur={(e) => setClip(i, { from: Number(e.target.value) || 0 })} />s
                  </label>
                  <label>
                    até <input type="number" min={0} step={0.5} placeholder="fim" defaultValue={c.to ?? ''} onBlur={(e) => setClip(i, { to: e.target.value === '' ? null : Number(e.target.value) })} />s
                  </label>
                  <button className="icon-btn" aria-label="Subir" onClick={() => move(i, -1)} disabled={i === 0}>
                    ↑
                  </button>
                  <button className="icon-btn" aria-label="Descer" onClick={() => move(i, 1)} disabled={i === plan.clips.length - 1}>
                    ↓
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        <div className="st-grid">
          <CardEditor label="Cartela de abertura" card={plan.titleCard} onChange={(c) => savePlan({ titleCard: c })} />
          <CardEditor label="Cartela final" card={plan.endCard} onChange={(c) => savePlan({ endCard: c })} />
        </div>
      </div>

      <div className="st-card">
        <h3>Montagem</h3>
        <div className="st-grid">
          <Field label="Qualidade da montagem">
            <select value={res} onChange={(e) => setRes(e.target.value)}>
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p (amplia o vídeo)</option>
            </select>
          </Field>
          <Field label={`Fade de entrada e saída: ${plan.fade}s`}>
            <input type="range" min={0} max={2} step={0.1} value={plan.fade} onChange={(e) => savePlan({ fade: Number(e.target.value) })} />
          </Field>
          <Field label={`Volume da trilha: ${Math.round(plan.music.volume * 100)}%`} hint={plan.music.mood ? `Clima sugerido pelo Editor: ${plan.music.mood}` : undefined}>
            <input type="range" min={0.05} max={1} step={0.05} value={plan.music.volume} onChange={(e) => savePlan({ music: { ...plan.music, volume: Number(e.target.value) } })} />
          </Field>
        </div>
        <div className="st-actions">
          <button className="btn" onClick={() => music.current?.click()}>
            <Music size={14} /> {p.outputs.music ? 'Trocar trilha' : 'Enviar trilha (mp3/wav)'}
          </button>
          {p.outputs.music && <small className="okc">Trilha enviada ✓</small>}
          <input ref={music} type="file" accept="audio/*" hidden onChange={async (e) => e.target.files?.[0] && run('Enviando', 'POST', '/music', { dataUrl: await readFileAsDataUrl(e.target.files[0]) })} />
          <button className="btn btn--primary" disabled={!!busy || !ready} onClick={build}>
            <Spin on={busy === 'Montando o filme'} /> <Clapperboard size={15} /> {p.outputs.film ? 'Montar de novo' : 'Montar filme'}
          </button>
        </div>
        <p className="st-sub">
          Mixagem automática: a trilha abaixa sozinha quando há fala ou som nos blocos, e o volume final fica no padrão do YouTube (-14 LUFS), sem estourar.
        </p>
        {p.outputs.film && (
          <div className="st-final">
            <video src={fileUrl(p, p.outputs.film.file, p.outputs.film.at)} controls preload="metadata" poster={filmPoster(p)} />
            <div className="st-actions">
              <a className="btn" href={dl(p, p.outputs.film.file)}>
                <Download size={14} /> Baixar filme ({Math.round(p.outputs.film.duration ?? 0)}s{p.outputs.film.resolution ? ` · ${p.outputs.film.resolution}` : ''})
              </a>
              {p.outputs.subtitles && (
                <a className="btn" href={dl(p, p.outputs.subtitles.file)} data-tip="Envie no YouTube em Legendas. Os tempos são aproximados: confira no editor de legendas do YouTube.">
                  <Subtitles size={14} /> Baixar legendas (.srt)
                </a>
              )}
            </div>
          </div>
        )}
      </div>
      {notes.length > 0 && (
        <div className="st-card">
          <h3>Para colocar depois (anotado pelo Diretor)</h3>
          <p className="st-sub">Legendas, sons e música que não saem bem da IA. Adicione num editor (CapCut, DaVinci…) por cima do filme montado.</p>
          <ul className="st-post">
            {notes.map(({ i, s }) => (
              <li key={s.id}>
                <b>Bloco {i + 1}</b> {s.postNotes}
              </li>
            ))}
          </ul>
        </div>
      )}
      {picker && <TextModelPicker field="editorModel" title="Qual modelo é o editor?" subtitle="Decide cortes, ordem, transições e cartelas. Não precisa ser o mais caro: ele lê só a shot list." onClose={() => setPicker(false)} />}
    </div>
  )
}

// ---------------- 8. Thumb, trailer e YouTube ----------------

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
  const grad = pos === 'left' ? g.createLinearGradient(0, 0, W * 0.75, 0) : pos === 'bottom' ? g.createLinearGradient(0, H, 0, H * 0.35) : g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.6)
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
  const [mode, setMode] = useState<'ai' | 'frame'>(p.budget.approvedAt ? 'ai' : 'frame')
  const [text, setText] = useState(p.outputs.thumb?.text || y.thumbText || '')
  const [pos, setPos] = useState<'left' | 'center' | 'bottom'>('left')
  const put = (patch: Partial<Project['publish']>) => run('Salvando', 'PUT', '/fields', { publish: patch })
  const frames = [
    ...p.shots.flatMap((s, i) => [s.startFrame ? { rel: s.startFrame, label: `Bloco ${i + 1} · início` } : null, s.lastFrame ? { rel: s.lastFrame, label: `Bloco ${i + 1} · fim` } : null]),
    ...p.refs.map((r) => (r.image ? { rel: r.image, label: r.code } : null)),
  ].filter(Boolean) as { rel: string; label: string }[]
  async function applyText(t: string) {
    if (!p.outputs.thumb?.base) return
    const dataUrl = await renderThumbText(fileUrl(p, p.outputs.thumb.base, p.outputs.thumb.at), t, pos)
    await run('Escrevendo na thumbnail', 'POST', '/make/thumb-text', { dataUrl, text: t })
  }
  return (
    <div className="st-card">
      <h3>Thumbnail</h3>
      <div className="mp-bar">
        <button className={`mp-tab ${mode === 'ai' ? 'on' : ''}`} onClick={() => setMode('ai')}>
          <Sparkles size={13} /> Gerar com IA (≈ {usd(settings?.imageCostUsd ?? 0.04)})
        </button>
        <button className={`mp-tab ${mode === 'frame' ? 'on' : ''}`} onClick={() => setMode('frame')}>
          <ImageIcon size={13} /> Usar um quadro do filme (grátis)
        </button>
      </div>
      {mode === 'ai' ? (
        <>
          <Field label="Prompt (inglês)" hint="Um assunto grande, emoção forte, alto contraste. Sem texto: o título entra depois, abaixo.">
            <TextField area rows={3} value={y.thumbPrompt} onSave={(v) => put({ thumbPrompt: v })} />
          </Field>
          <Field label="Referências usadas">
            <div className="st-chips">
              {p.refs.map((r) => (
                <button key={r.code} className={`st-chip pick ${y.thumbRefs?.includes(r.code) ? 'on' : ''}`} onClick={() => put({ thumbRefs: y.thumbRefs?.includes(r.code) ? y.thumbRefs.filter((c) => c !== r.code) : [...(y.thumbRefs ?? []), r.code] })}>
                  {r.code}
                </button>
              ))}
            </div>
          </Field>
          <div className="st-actions">
            <button className="btn btn--primary" disabled={!!busy || !y.thumbPrompt || !p.budget.approvedAt} onClick={() => run('Gerando thumbnail', 'POST', '/make/thumb', {})} data-tip={p.budget.approvedAt ? '' : 'Aprove o orçamento na etapa Imagens'}>
              <Spin on={busy === 'Gerando thumbnail'} /> <ImageIcon size={15} /> {p.outputs.thumb ? 'Gerar outra' : 'Gerar thumbnail'}
            </button>
          </div>
        </>
      ) : (
        <div className="st-frames">
          {frames.length ? (
            frames.map((f) => (
              <button key={f.rel} className="st-frame" disabled={!!busy} onClick={() => run('Fazendo a thumbnail', 'POST', '/make/thumb-frame', { rel: f.rel })} data-tip="Usar este quadro">
                <img src={fileUrl(p, f.rel)} alt="" loading="lazy" />
                <small>{f.label}</small>
              </button>
            ))
          ) : (
            <small>Ainda não há quadros: gere imagens ou vídeos primeiro.</small>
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
            <Field label="Título na thumbnail (opcional)" hint="2–4 palavras grandes. Fica nítido porque o app escreve, não a IA.">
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
            <button className="btn btn--soft" disabled={!!busy || !p.outputs.thumb.base} onClick={() => applyText(text)}>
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
  const set = (i: number, patch: Partial<TrailerCut>) => put(plan.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const total = plan.reduce((a, c) => a + Math.max(0, c.to - c.from), 0)
  const ready = plan.length > 0 && plan.every((c) => p.shots.find((s) => s.id === c.shotId)?.clip)
  async function build() {
    const title = renderCard({ text: p.title, sub: 'em breve', seconds: 2.5 }, p.idea.aspect)
    await run('Montando o trailer', 'POST', '/make/trailer', { cards: { title } })
  }
  return (
    <div className="st-card">
      <h3>Trailer</h3>
      <p className="st-sub">Cortes escolhidos pelo Diretor (sem revelar o final), terminando numa cartela com o título. Se você enviou uma trilha, ela entra por baixo. Total: {Math.round(total * 10) / 10}s.</p>
      <div className="st-trailer">
        {plan.map((c, i) => (
          <div key={`${c.shotId}-${i}`} className="st-cut">
            <select value={c.shotId} onChange={(e) => set(i, { shotId: e.target.value })} aria-label="Bloco">
              {p.shots.map((s, k) => (
                <option key={s.id} value={s.id}>
                  Bloco {k + 1} · {s.title}
                </option>
              ))}
            </select>
            <span>de</span>
            <input type="number" min={0} step={0.5} defaultValue={c.from} onBlur={(e) => set(i, { from: Number(e.target.value) || 0 })} />
            <span>a</span>
            <input type="number" min={0} step={0.5} defaultValue={c.to} onBlur={(e) => set(i, { to: Number(e.target.value) || c.from + 2 })} />
            <span>s</span>
            <button className="icon-btn" aria-label="Tirar corte" onClick={() => put(plan.filter((_, k) => k !== i))}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        {p.shots.length > 0 && (
          <button className="btn btn--sm btn--ghost" onClick={() => put([...plan, { shotId: p.shots[0].id, from: 0, to: 2 }])}>
            <Plus size={13} /> Adicionar corte
          </button>
        )}
      </div>
      <div className="st-actions">
        <button className="btn btn--primary" disabled={!!busy || !ready} onClick={build}>
          <Spin on={busy === 'Montando o trailer'} /> <Clapperboard size={15} /> {p.outputs.trailer ? 'Montar de novo' : 'Montar trailer'}
        </button>
        {p.outputs.trailer && (
          <a className="btn" href={dl(p, p.outputs.trailer.file)}>
            <Download size={14} /> Baixar trailer
          </a>
        )}
      </div>
      {p.outputs.trailer && <video className="st-final-v" src={fileUrl(p, p.outputs.trailer.file, p.outputs.trailer.at)} controls preload="metadata" poster={filmPoster(p)} />}
    </div>
  )
}

export function PublishStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const toast = useStore((s) => s.toast)
  const go = useStudio((s) => s.setStage)
  const y = p.publish
  const put = (patch: Partial<Project['publish']>) => run('Salvando', 'PUT', '/fields', { publish: patch })
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Copiado.', 'success'))
  const checks: { ok: boolean; text: string; act?: () => void }[] = [
    { ok: !!p.outputs.film, text: p.outputs.film ? 'Filme montado' : 'Monte o filme (etapa Edição)', act: () => go('edit') },
    { ok: !!p.outputs.thumb, text: p.outputs.thumb ? `Thumbnail 1280x720${p.outputs.thumb.text ? ' com título' : ''}` : 'Faça a thumbnail' },
    { ok: !!y.youtubeTitle, text: y.youtubeTitle ? 'Título, descrição e tags' : 'Gere o texto do YouTube' },
    { ok: true, text: p.outputs.subtitles ? 'Legendas .srt prontas (envie em "Legendas")' : 'Sem falas: sem legendas' },
    { ok: true, text: 'No YouTube Studio, marque "Conteúdo alterado ou sintético: Sim" (feito com IA)' },
  ]
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Checklist de publicação</h3>
        <div className="st-preflight">
          {checks.map((c) => (
            <button key={c.text} className={`st-pf ${c.ok ? 'ok' : 'warn'}`} onClick={c.act} disabled={!c.act}>
              <CheckCircle2 size={14} /> {c.text}
            </button>
          ))}
        </div>
      </div>
      <div className="st-card">
        <h3>Pacote de lançamento</h3>
        <p className="st-sub">O Diretor escreve título, descrição (com o aviso de IA), tags, o prompt e o título da thumbnail e escolhe os cortes do trailer.</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !p.shots.length} onClick={() => run('Diretor escrevendo', 'POST', '/director/publish')}>
            <Spin on={busy === 'Diretor escrevendo'} /> <Sparkles size={15} /> {y.youtubeTitle ? 'Gerar outro pacote' : 'Gerar pacote com o Diretor'}
          </button>
        </div>
        <Field label={`Título do YouTube (${(y.youtubeTitle ?? '').length}/100${(y.youtubeTitle ?? '').length > 60 ? ' · acima de 60 corta no celular' : ''})`}>
          <TextField value={y.youtubeTitle} onSave={(v) => put({ youtubeTitle: v })} />
        </Field>
        <Field label="Descrição" wide>
          <TextField area rows={7} value={y.description} onSave={(v) => put({ description: v })} />
        </Field>
        <div className="st-grid">
          <Field label="Tags (separadas por vírgula)">
            <TextField value={(y.tags ?? []).join(', ')} onSave={(v) => put({ tags: v.split(',').map((t) => t.trim()).filter(Boolean) })} />
          </Field>
          <Field label="Hashtags">
            <TextField value={y.hashtags} onSave={(v) => put({ hashtags: v })} />
          </Field>
        </div>
        <Field label="Comentário fixado">
          <TextField value={y.pinnedComment} onSave={(v) => put({ pinnedComment: v })} />
        </Field>
        <div className="st-actions">
          <button className="btn" disabled={!y.youtubeTitle} onClick={() => copy(`${y.youtubeTitle}\n\n${y.description}\n\n${y.hashtags}`)}>
            <Copy size={14} /> Copiar título + descrição
          </button>
          <button className="btn" disabled={!!busy || !y.youtubeTitle} onClick={() => run('Salvando', 'POST', '/make/youtube')}>
            Salvar como arquivo .txt
          </button>
          {p.outputs.youtube && (
            <a className="btn" href={dl(p, p.outputs.youtube.file)}>
              <Download size={14} /> Baixar .txt
            </a>
          )}
        </div>
      </div>
      <ThumbCard p={p} />
      <TrailerCard p={p} />
      <Notice>
        Gasto total do projeto: <b>{usd(p.spent)}</b>
        {p.budget.limit ? ` de ${usd(p.budget.limit)}` : ''}.
      </Notice>
    </div>
  )
}
