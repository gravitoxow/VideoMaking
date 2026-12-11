import { Clapperboard, Copy, Download, Image as ImageIcon, Music, Scissors, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { fileUrl, readFileAsDataUrl, useStudio, type EditCard, type EditClip, type EditPlan, type Project } from './api'
import { TextModelPicker } from './ModelPicker'
import { Field, Notice, Spin, TextField, usd, useApi } from './ui'

function dl(p: Project, rel: string) {
  return `${fileUrl(p, rel)}&download=1`
}

// ---------------- 7. Edição ----------------
function defaultPlan(p: Project): EditPlan {
  return { clips: p.shots.map((_, i) => ({ shot: i + 1, from: 0, to: null, transition: 'cut', transitionSec: 0.6 })), titleCard: null, endCard: null, fade: 0.6, music: { mood: '', volume: 0.25 }, notes: '' }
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
  const plan = p.editPlan ?? defaultPlan(p)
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
        {plan.notes && <Notice>{plan.notes}</Notice>}
      </div>

      <div className="st-card">
        <h3>Linha do tempo</h3>
        <div className="st-timeline">
          {plan.clips.map((c, i) => {
            const s = p.shots[c.shot - 1]
            if (!s) return null
            return (
              <div key={c.shot} className="st-tl">
                {i > 0 && (
                  <div className="st-tl__tr">
                    <select value={c.transition} onChange={(e) => setClip(i, { transition: e.target.value as EditClip['transition'] })} aria-label="Transição">
                      <option value="cut">Corte seco</option>
                      <option value="dissolve">Dissolver</option>
                      <option value="fade">Fade</option>
                    </select>
                    {s.frameMode === 'prev_last' && c.transition !== 'cut' && <small className="bad">continuação direta: prefira corte</small>}
                  </div>
                )}
                <div className="st-tl__clip">
                  <div className="st-tl__pic">{s.lastFrame ? <img src={fileUrl(p, s.lastFrame)} alt="" /> : null}</div>
                  <div className="st-tl__info">
                    <strong>
                      {c.shot}. {s.title}
                    </strong>
                    <small>{s.duration}s</small>
                  </div>
                  <label>
                    de <input type="number" min={0} step={0.5} defaultValue={c.from} onBlur={(e) => setClip(i, { from: Number(e.target.value) })} />s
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
        {p.outputs.film && (
          <div className="st-final">
            <video src={fileUrl(p, p.outputs.film.file, p.outputs.film.at)} controls />
            <a className="btn" href={dl(p, p.outputs.film.file)}>
              <Download size={14} /> Baixar filme ({Math.round(p.outputs.film.duration ?? 0)}s)
            </a>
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
export function PublishStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const toast = useStore((s) => s.toast)
  const y = p.publish
  const put = (patch: Partial<Project['publish']>) => run('Salvando', 'PUT', '/fields', { publish: patch })
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Copiado.', 'success'))
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Pacote de lançamento</h3>
        <p className="st-sub">O Diretor escreve título, descrição, tags, o prompt da thumbnail e escolhe os cortes do trailer (sem revelar o final).</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !p.shots.length} onClick={() => run('Diretor escrevendo', 'POST', '/director/publish')}>
            <Spin on={busy === 'Diretor escrevendo'} /> <Sparkles size={15} /> {y.youtubeTitle ? 'Gerar outro pacote' : 'Gerar pacote com o Diretor'}
          </button>
        </div>
        <Field label="Título do YouTube">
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

      <div className="st-card">
        <h3>Thumbnail</h3>
        <Field label="Prompt (inglês)">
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
          <small>≈ US$ 0,04</small>
          {p.outputs.thumb && (
            <a className="btn" href={dl(p, p.outputs.thumb.file)}>
              <Download size={14} /> Baixar JPG
            </a>
          )}
        </div>
        {p.outputs.thumb && <img className="st-thumb" src={fileUrl(p, p.outputs.thumb.file, p.outputs.thumb.at)} alt="Thumbnail" />}
      </div>

      <div className="st-card">
        <h3>Trailer</h3>
        <p className="st-sub">Cortes escolhidos pelo Diretor (bloco, início e fim em segundos). Edite se quiser.</p>
        <div className="st-trailer">
          {(y.trailerPlan ?? []).map((c, i) => (
            <div key={i} className="st-cut">
              <span>Bloco</span>
              <input type="number" min={1} max={p.shots.length} defaultValue={c.shot} onBlur={(e) => put({ trailerPlan: y.trailerPlan.map((x, k) => (k === i ? { ...x, shot: Number(e.target.value) } : x)) })} />
              <span>de</span>
              <input type="number" min={0} step={0.5} defaultValue={c.from} onBlur={(e) => put({ trailerPlan: y.trailerPlan.map((x, k) => (k === i ? { ...x, from: Number(e.target.value) } : x)) })} />
              <span>a</span>
              <input type="number" min={0} step={0.5} defaultValue={c.to} onBlur={(e) => put({ trailerPlan: y.trailerPlan.map((x, k) => (k === i ? { ...x, to: Number(e.target.value) } : x)) })} />
              <span>s</span>
            </div>
          ))}
        </div>
        <div className="st-actions">
          <button className="btn btn--primary" disabled={!!busy || !(y.trailerPlan ?? []).length || !p.shots.every((s) => s.clip)} onClick={() => run('Montando o trailer', 'POST', '/make/trailer', {})}>
            <Spin on={busy === 'Montando o trailer'} /> <Clapperboard size={15} /> {p.outputs.trailer ? 'Montar de novo' : 'Montar trailer'}
          </button>
          {p.outputs.trailer && (
            <a className="btn" href={dl(p, p.outputs.trailer.file)}>
              <Download size={14} /> Baixar trailer
            </a>
          )}
        </div>
        {p.outputs.trailer && <video className="st-final-v" src={fileUrl(p, p.outputs.trailer.file, p.outputs.trailer.at)} controls />}
      </div>
      <Notice>
        Gasto total do projeto: <b>{usd(p.spent)}</b>
        {p.budget.limit ? ` de ${usd(p.budget.limit)}` : ''}.
      </Notice>
    </div>
  )
}
