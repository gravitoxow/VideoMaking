import { Clapperboard, Copy, Download, Image as ImageIcon, Music, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { fileUrl, readFileAsDataUrl, type Project } from './api'
import { Field, Notice, Spin, TextField, usd, useApi } from './ui'

function dl(p: Project, rel: string) {
  return `${fileUrl(p, rel)}&download=1`
}

// ---------------- 7. Edição ----------------
export function EditStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [fade, setFade] = useState(0.6)
  const [res, setRes] = useState('720p')
  const [vol, setVol] = useState(0.25)
  const music = useRef<HTMLInputElement>(null)
  const ready = p.shots.length > 0 && p.shots.every((s) => s.clip)
  const notes = p.shots.map((s, i) => ({ i, s })).filter((x) => x.s.postNotes.trim())
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Montagem do filme</h3>
        <p className="st-sub">O app junta os blocos na ordem (ffmpeg embutido), padroniza tamanho e som, e aplica fade de entrada e saída. Trilha opcional por cima.</p>
        {!ready && <Notice tone="warn">Faltam vídeos: gere todos os blocos na etapa Vídeos.</Notice>}
        <div className="st-grid">
          <Field label="Qualidade da montagem">
            <select value={res} onChange={(e) => setRes(e.target.value)}>
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p (amplia o vídeo)</option>
            </select>
          </Field>
          <Field label={`Fade de entrada e saída: ${fade}s`}>
            <input type="range" min={0} max={2} step={0.1} value={fade} onChange={(e) => setFade(Number(e.target.value))} />
          </Field>
          <Field label={`Volume da trilha: ${Math.round(vol * 100)}%`}>
            <input type="range" min={0.05} max={1} step={0.05} value={vol} onChange={(e) => setVol(Number(e.target.value))} />
          </Field>
        </div>
        <div className="st-actions">
          <button className="btn" onClick={() => music.current?.click()}>
            <Music size={14} /> {p.outputs.music ? 'Trocar trilha' : 'Enviar trilha (mp3/wav)'}
          </button>
          {p.outputs.music && <small className="okc">Trilha enviada ✓</small>}
          <input ref={music} type="file" accept="audio/*" hidden onChange={async (e) => e.target.files?.[0] && run('Enviando', 'POST', '/music', { dataUrl: await readFileAsDataUrl(e.target.files[0]) })} />
          <button className="btn btn--primary" disabled={!!busy || !ready} onClick={() => run('Montando o filme', 'POST', '/make/film', { fade, resolution: res, musicVolume: vol })}>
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
          <h3>Para colocar na edição (anotado pelo Diretor)</h3>
          <p className="st-sub">Legendas, textos, sons e música que não saem bem da IA. Adicione num editor (CapCut, DaVinci…) por cima do filme montado.</p>
          <ul className="st-post">
            {notes.map(({ i, s }) => (
              <li key={s.id}>
                <b>Bloco {i + 1}</b> {s.postNotes}
              </li>
            ))}
          </ul>
        </div>
      )}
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
