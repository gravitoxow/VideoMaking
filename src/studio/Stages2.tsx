import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Link2, Pause, Play, Plus, RotateCcw, Sparkles, Trash2, Upload, XCircle } from 'lucide-react'
import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { fileUrl, rateOf, readFileAsDataUrl, useStudio, type Project, type Ref, type Shot } from './api'
import { VideoModelPicker } from './ModelPicker'
import { Field, Notice, Spin, StageFooter, TextField, usd, useApi } from './ui'

const MODE: Record<Shot['frameMode'], { label: string; tip: string }> = {
  start_image: { label: 'Imagem de partida', tip: 'O app cria um quadro inicial com personagem + cenário e usa como primeiro quadro.' },
  prev_last: { label: 'Último quadro do bloco anterior', tip: 'Continuação direta: o primeiro quadro é o último quadro do bloco anterior.' },
  none: { label: 'Só referências', tip: 'Sem primeiro quadro; só as imagens de referência.' },
}

const approve = (run: ReturnType<typeof useApi>['run'], stage: string, next: string) => async () => {
  await run('Salvando', 'PUT', '/fields', { approved: { [stage]: true } })
  useStudio.getState().setStage(next as never)
}

// ---------------- 4. Shots ----------------
function ShotCard({ p, s, i }: { p: Project; s: Shot; i: number }) {
  const { run } = useApi()
  const [open, setOpen] = useState(false)
  const put = (patch: Partial<Shot>) => run('Salvando', 'PUT', `/shots/${s.id}`, patch)
  const locked = s.status === 'done' || s.status === 'running'
  const move = (d: number) => {
    const ids = p.shots.map((x) => x.id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run('Movendo', 'POST', '/shots/reorder', { ids })
  }
  return (
    <>
      {s.frameMode === 'prev_last' && i > 0 && (
        <div className="st-link">
          <Link2 size={13} /> usa o último quadro do bloco {i}
        </div>
      )}
      <div className={`st-shot ${s.status}`}>
        <div className="st-shot__head" onClick={() => setOpen(!open)}>
          <span className="st-n">{i + 1}</span>
          <div className="st-shot__title">
            <strong>{s.title}</strong>
            <small>{s.summary}</small>
          </div>
          <span className={`st-chip mode-${s.frameMode}`} data-tip={MODE[s.frameMode].tip}>
            {MODE[s.frameMode].label}
          </span>
          <span className="st-chip">{s.duration}s</span>
          {s.refs.map((c) => (
            <span key={c} className="st-code sm">
              {c}
            </span>
          ))}
          <ChevronDown size={16} className={open ? 'rot' : ''} />
        </div>
        {open && (
          <div className="st-shot__body">
            <div className="st-grid">
              <Field label="Título">
                <TextField value={s.title} onSave={(v) => put({ title: v })} />
              </Field>
              <Field label="Duração (s, máx. 15)">
                <input type="number" min={2} max={15} defaultValue={s.duration} disabled={locked} onBlur={(e) => put({ duration: Math.max(2, Math.min(15, Number(e.target.value))) })} />
              </Field>
              <Field label="Primeiro quadro">
                <select value={s.frameMode} disabled={locked} onChange={(e) => put({ frameMode: e.target.value as Shot['frameMode'], startImage: e.target.value === 'start_image' ? s.startImage ?? { prompt: s.summary, refs: s.refs } : undefined })}>
                  {(Object.keys(MODE) as Shot['frameMode'][]).map((m) => (
                    <option key={m} value={m} disabled={m === 'prev_last' && i === 0}>
                      {MODE[m].label}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="st-check">
                <input type="checkbox" checked={s.audio} disabled={locked} onChange={(e) => put({ audio: e.target.checked })} /> Gerar áudio neste bloco (fala/som)
              </label>
            </div>
            <Field label="Referências usadas neste bloco">
              <div className="st-chips">
                {p.refs.map((r) => (
                  <button key={r.code} className={`st-chip pick ${s.refs.includes(r.code) ? 'on' : ''}`} disabled={locked} onClick={() => put({ refs: s.refs.includes(r.code) ? s.refs.filter((c) => c !== r.code) : [...s.refs, r.code] })}>
                    {r.code}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Continuidade (por quê)">
              <TextField area rows={2} value={s.continuityNote} onSave={(v) => put({ continuityNote: v })} />
            </Field>
            {s.frameMode === 'start_image' && (
              <Field label="Imagem de partida (inglês)">
                <TextField area rows={3} value={s.startImage?.prompt ?? ''} onSave={(v) => put({ startImage: { prompt: v, refs: s.startImage?.refs ?? s.refs } })} />
              </Field>
            )}
            <Field label="Prompt do vídeo (inglês; [[CÓDIGO]] vira Image N)">
              <TextField area rows={8} mono value={s.prompt} onSave={(v) => put({ prompt: v })} />
            </Field>
            <Field label="Fala (opcional)">
              <TextField value={s.dialogue} onSave={(v) => put({ dialogue: v })} />
            </Field>
            <Field label="Para a edição (legendas, sons, música)">
              <TextField area rows={2} value={s.postNotes} onSave={(v) => put({ postNotes: v })} />
            </Field>
            <div className="st-actions">
              <button className="icon-btn" aria-label="Subir" onClick={() => move(-1)} disabled={locked}>
                <ArrowUp size={15} />
              </button>
              <button className="icon-btn" aria-label="Descer" onClick={() => move(1)} disabled={locked}>
                <ArrowDown size={15} />
              </button>
              <button className="btn btn--sm danger" disabled={locked} onClick={() => run('Removendo', 'DELETE', `/shots/${s.id}`)}>
                <Trash2 size={13} /> Remover bloco
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export function ShotsStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const total = p.shots.reduce((a, s) => a + s.duration, 0)
  const rn = p.reviewNotes as { issues?: { shot: number; severity: string; problem: string; fix: string }[]; summary?: string; ok?: boolean }
  const issues = rn.issues ?? []
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Shot list</h3>
        <p className="st-sub">O roteiro vira blocos de até 15 s. Para cada bloco o Diretor decide se usa o último quadro do bloco anterior, uma imagem de partida ou só referências, e quais referências entram.</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !p.refs.length} onClick={() => run('Diretor planejando', 'POST', '/director/shots', {})}>
            <Spin on={busy === 'Diretor planejando'} /> <Sparkles size={15} /> {p.shots.length ? 'Replanejar blocos' : 'Planejar shots'}
          </button>
          <button className="btn" disabled={!!busy || !p.shots.length} onClick={() => run('Diretor revisando', 'POST', '/director/shotsReview')}>
            <Spin on={busy === 'Diretor revisando'} /> Checar continuidade
          </button>
          <button className="btn" disabled={!!busy} onClick={() => run('Adicionando', 'POST', '/shots', { refs: [], frameMode: 'none' })}>
            <Plus size={14} /> Bloco manual
          </button>
          {p.shots.length > 0 && (
            <span className="st-total">
              {p.shots.length} blocos · {Math.floor(total / 60)}min {total % 60}s · vídeos {p.estimate.priceUnknown ? 'com preço desconhecido' : `≈ ${usd(p.estimate.videos)}`} a {p.budget.resolution}
            </span>
          )}
        </div>
        {p.shotNotes && <Notice>{p.shotNotes}</Notice>}
        {(rn.summary || issues.length > 0) && (
          <div className="st-review">
            <strong>{issues.length ? 'Pontos de atenção do supervisor de continuidade' : 'Continuidade OK'}</strong>
            <p>{rn.summary}</p>
            {issues.map((x, k) => (
              <div key={k} className={`st-issue ${x.severity}`}>
                <b>Bloco {x.shot}</b> · {x.problem} <em>→ {x.fix}</em>
              </div>
            ))}
            {issues.length > 0 && (
              <button className="btn btn--sm btn--soft" disabled={!!busy} onClick={() => run('Diretor corrigindo', 'POST', '/director/shots', { feedback: issues.map((x) => `Bloco ${x.shot}: ${x.problem} Correção: ${x.fix}`).join('\n') })}>
                <Spin on={busy === 'Diretor corrigindo'} /> Aplicar correções (replaneja os blocos ainda não gerados)
              </button>
            )}
          </div>
        )}
      </div>
      <div className="st-shots">
        {p.shots.map((s, i) => (
          <ShotCard key={s.id} p={p} s={s} i={i} />
        ))}
      </div>
      <StageFooter stage="Shots" next="Imagens" disabled={!p.shots.length || !!busy} onApprove={approve(run, 'shots', 'images')} />
    </div>
  )
}

// ---------------- Orçamento (usado em Imagens e Vídeos) ----------------
export function BudgetCard({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [limit, setLimit] = useState(String(p.budget.limit || Math.max(1, Math.ceil(p.estimate.total))))
  const [res, setRes] = useState(p.budget.resolution)
  const [audio, setAudio] = useState(p.budget.audio)
  const [first, setFirst] = useState(p.budget.reviewFirst)
  const [each, setEach] = useState(p.budget.reviewEach)
  const dialog = useStore((s) => s.dialog)
  const approved = !!p.budget.approvedAt
  const pct = p.budget.limit ? Math.min(100, (p.spent / p.budget.limit) * 100) : 0
  const lim = Number(limit)
  const vmodels = useStudio((s) => s.videoModels)
  const vmodel = vmodels.find((m) => m.id === useStudio.getState().settings?.videoModel)
  const resOptions = vmodel?.resolutions.length ? vmodel.resolutions : ['480p', '720p', '1080p']
  const price = rateOf(vmodel, res)
  const vids = price == null ? null : p.shots.reduce((a, s) => a + s.duration, 0) * price
  async function approveBudget() {
    const ok = await dialog({
      title: `Aprovar orçamento de ${usd(lim)}?`,
      message: `O Estúdio poderá gastar até ${usd(lim)} neste projeto (imagens e vídeos) sem perguntar de novo a cada item. Os limites diário e por vídeo, o bloqueio de duplicatas e a regra de nunca reenviar sozinho continuam valendo. Você pode pausar a qualquer momento.`,
      confirmLabel: `Aprovar ${usd(lim)}`,
    })
    if (ok) run('Salvando', 'POST', '/budget', { limit: lim, resolution: res, audio, reviewFirst: first, reviewEach: each })
  }
  return (
    <div className={`st-card st-budget ${approved ? 'ok' : ''}`}>
      <h3>Orçamento do projeto {approved && <span className="st-chip ok">aprovado</span>}</h3>
      <p className="st-sub">Você aprova uma vez. Depois o Estúdio gera sozinho até esse limite e para quando acabar. Estimativa para fazer tudo: imagens ≈ {usd(p.estimate.images)} + vídeos a {res} {vids == null ? '= preço deste modelo desconhecido (escolha outro modelo para gerar)' : `≈ ${usd(vids)}`}.</p>
      <div className="st-grid">
        <Field label="Limite do projeto (US$)">
          <input type="number" min={0.5} step={0.5} value={limit} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        <Field label="Qualidade dos vídeos" hint="480p = rascunho barato · 720p = bom · 1080p = final">
          <select value={res} onChange={(e) => setRes(e.target.value)}>
            {resOptions.map((r) => (
              <option key={r} value={r}>
                {r}
                {rateOf(vmodel, r) != null ? ` · US$ ${rateOf(vmodel, r)!.toFixed(2).replace('.', ',')}/s` : ''}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="st-check">
        <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} /> Parar depois do 1º bloco para eu aprovar o visual (recomendado)
      </label>
      <label className="st-check">
        <input type="checkbox" checked={each} onChange={(e) => setEach(e.target.checked)} /> Parar depois de cada bloco
      </label>
      <label className="st-check">
        <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} /> Permitir áudio nos blocos marcados com fala/som
      </label>
      {approved && (
        <div className="st-meter">
          <div className="st-meter__bar">
            <i style={{ width: `${pct}%` }} />
          </div>
          <span>
            Gasto {usd(p.spent)} de {usd(p.budget.limit)} · restam {usd(p.remaining)}
          </span>
        </div>
      )}
      <div className="st-actions">
        <button className="btn btn--primary" disabled={!!busy || !(lim > 0) || p.active} onClick={approveBudget}>
          {approved ? 'Atualizar orçamento' : 'Aprovar orçamento'}
        </button>
        {!approved && <small>Nada é gerado antes disso.</small>}
      </div>
    </div>
  )
}

// ---------------- 5. Imagens ----------------
function Thumb({ p, rel, label, sub, onUpload, onGen, onClear, state, err }: { p: Project; rel?: string; label: string; sub?: string; onUpload: (d: string) => void; onGen: () => void; onClear?: () => void; state?: string; err?: string }) {
  const inp = useRef<HTMLInputElement>(null)
  const { busy } = useApi()
  return (
    <div className="st-img">
      <div className="st-img__pic">{rel ? <img src={fileUrl(p, rel)} alt={label} /> : <span>{state === 'running' ? 'Gerando…' : 'sem imagem'}</span>}</div>
      <strong>{label}</strong>
      {sub && <small>{sub}</small>}
      {err && <small className="bad">{err}</small>}
      <div className="st-actions">
        <button className="btn btn--sm" disabled={!!busy || p.active || !p.budget.approvedAt} onClick={onGen} data-tip={p.budget.approvedAt ? 'Gera com a IA (cobra do orçamento)' : 'Aprove o orçamento primeiro'}>
          <Sparkles size={13} /> {rel ? 'Refazer' : 'Gerar'}
        </button>
        <button className="btn btn--sm" onClick={() => inp.current?.click()}>
          <Upload size={13} /> Enviar
        </button>
        {rel && onClear && (
          <button className="icon-btn" aria-label="Remover" onClick={onClear}>
            <XCircle size={14} />
          </button>
        )}
        <input ref={inp} type="file" accept="image/*" hidden onChange={async (e) => e.target.files?.[0] && onUpload(await readFileAsDataUrl(e.target.files[0]))} />
      </div>
    </div>
  )
}

export function RunBanner({ p, task }: { p: Project; task: 'images' | 'videos' }) {
  const { busy, run } = useApi()
  const tone = p.run.state === 'error' ? 'bad' : p.run.state === 'review' ? 'warn' : p.run.state === 'done' ? 'ok' : 'info'
  if (p.run.state === 'idle' || (p.run.task ?? task) !== task) return null
  return (
    <Notice tone={tone}>
      <div className="st-banner">
        <span>{p.run.state === 'running' ? <Spin on /> : null} {p.run.detail}</span>
        {p.active && (
          <button className="btn btn--sm" onClick={() => run('Pausando', 'POST', '/pause')}>
            <Pause size={13} /> Pausar depois deste item
          </button>
        )}
        {p.run.state === 'review' && !p.active && (
          <button className="btn btn--sm btn--primary" disabled={!!busy} onClick={() => run('Iniciando', 'POST', '/run', { task: 'videos' })}>
            <Play size={13} /> Gostei, continuar
          </button>
        )}
      </div>
    </Notice>
  )
}

export function ImagesStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const missing = p.refs.filter((r) => !r.image).length + p.shots.filter((s) => s.frameMode === 'start_image' && !s.startFrame).length
  const starts = p.shots.map((s, i) => ({ s, i })).filter((x) => x.s.frameMode === 'start_image')
  return (
    <div className="st-stack">
      <BudgetCard p={p} />
      <div className="st-card">
        <h3>Imagens de referência</h3>
        <p className="st-sub">Uma imagem limpa de cada personagem, cenário e objeto, mais o quadro inicial dos blocos que partem de uma imagem. Gere pelo app ou envie as suas (de qualquer lugar).</p>
        <div className="st-actions">
          <button className="btn btn--primary" disabled={!!busy || p.active || !p.budget.approvedAt || !missing} onClick={() => run('Iniciando', 'POST', '/run', { task: 'images' })}>
            <Sparkles size={15} /> Gerar tudo que falta ({missing})
          </button>
          <small>≈ {usd(p.estimate.images)} · uma de cada vez, parando se algo falhar.</small>
        </div>
        <RunBanner p={p} task="images" />
        <div className="st-imgs">
          {p.refs.map((r: Ref) => (
            <Thumb key={r.code} p={p} rel={r.image} label={`${r.code} · ${r.name}`} sub={r.kind === 'character' ? 'personagem' : r.kind === 'location' ? 'cenário' : 'objeto'} state={r.status} err={r.error}
              onUpload={(d) => run('Enviando', 'POST', `/refs/${r.code}/upload`, { as: 'image', dataUrl: d })} onGen={() => run('Gerando imagem', 'POST', `/refs/${r.code}/generate`)} onClear={() => run('Removendo', 'POST', `/refs/${r.code}/clear`)} />
          ))}
        </div>
      </div>
      {starts.length > 0 && (
        <div className="st-card">
          <h3>Quadros de partida dos blocos</h3>
          <p className="st-sub">Usam as imagens acima para compor o primeiro quadro (personagem no cenário). Precisam das referências prontas.</p>
          <div className="st-imgs">
            {starts.map(({ s, i }) => (
              <Thumb key={s.id} p={p} rel={s.startFrame} label={`Bloco ${i + 1}`} sub={s.title} state={s.startStatus} err={s.startStatus === 'error' ? s.error : undefined}
                onUpload={(d) => run('Enviando', 'POST', `/shots/${s.id}/upload-start`, { dataUrl: d })} onGen={() => run('Gerando quadro', 'POST', `/shots/${s.id}/start-frame`)} />
            ))}
          </div>
        </div>
      )}
      <StageFooter stage="Imagens" next="Vídeos" label="Ir para Vídeos" disabled={!!busy} onApprove={async () => useStudio.getState().setStage('videos')} />
    </div>
  )
}

// ---------------- Modelo de vídeo (cartão) ----------------
export function VideoModelCard({ p }: { p: Project }) {
  const [open, setOpen] = useState(false)
  const settings = useStudio((s) => s.settings)
  const models = useStudio((s) => s.videoModels)
  const m = models.find((x) => x.id === settings?.videoModel)
  const total = p.shots.reduce((a, s) => a + s.duration, 0)
  const r = rateOf(m, p.budget.resolution)
  return (
    <div className="st-card st-modelcard">
      <div>
        <h3>
          Modelo de vídeo: {m?.name ?? settings?.videoModel ?? '…'}
          {m?.badges.map((b) => (
            <i key={b} className={`mp-badge ${b.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
              {b === 'Top' ? '★ Top' : b === 'Novo' ? '✦ Novo' : b}
            </i>
          ))}
        </h3>
        <p className="st-sub">
          {r != null ? `${m?.priceApprox ? '≈ ' : ''}US$ ${r.toFixed(2).replace('.', ',')}/s a ${p.budget.resolution} · ≈ ${usd(r * total)} para os ${total}s do curta. ` : 'Preço desconhecido: o Estúdio não gera sem estimativa. '}
          {m && !m.studioCompatible ? 'Este modelo tem menos controle de continuidade e rosto.' : ''}
        </p>
      </div>
      <button className="btn" disabled={p.active} onClick={() => setOpen(true)}>
        Trocar modelo
      </button>
      {open && <VideoModelPicker seconds={total} resolution={p.budget.resolution} onClose={() => setOpen(false)} />}
    </div>
  )
}

// ---------------- 6. Vídeos ----------------
export function VideosStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const dialog = useStore((s) => s.dialog)
  const done = p.shots.filter((s) => s.status === 'done').length
  const todo = p.shots.length - done
  const canGo = !!p.budget.approvedAt && todo > 0 && !p.active
  async function redo(s: Shot, i: number) {
    const ok = await dialog({ title: `Refazer o bloco ${i + 1}?`, message: `Isso envia o bloco de novo e cobra de novo (≈ ${usd(s.estimate ?? p.estimate.videos / Math.max(1, todo))}). Os blocos seguintes que usam o último quadro dele precisam ser refeitos depois.`, confirmLabel: 'Refazer e cobrar', danger: true })
    if (ok) run('Iniciando', 'POST', '/run', { task: 'videos', redoShot: s.id })
  }
  return (
    <div className="st-stack">
      <VideoModelCard p={p} />
      <BudgetCard p={p} />
      <div className="st-card">
        <h3>Geração dos vídeos</h3>
        <p className="st-sub">Os blocos saem em ordem. O último quadro de cada bloco é extraído sozinho e vira o primeiro quadro do próximo quando a shot list pede. Se algo falhar o Estúdio para e avisa; ele nunca reenvia por conta própria.</p>
        <div className="st-actions">
          <button className="btn btn--primary btn--lg" disabled={!!busy || !canGo || !!p.estimate.priceUnknown} onClick={() => run('Iniciando', 'POST', '/run', { task: 'videos' })}>
            <Play size={16} /> {done ? 'Continuar geração' : 'Gerar curta'} ({todo} blocos · {p.estimate.priceUnknown ? 'preço desconhecido' : `≈ ${usd(p.estimate.videos)}`})
          </button>
          {!p.budget.approvedAt && <small className="bad">Aprove o orçamento acima para liberar.</small>}
        </div>
        <RunBanner p={p} task="videos" />
        <div className="st-vids">
          {p.shots.map((s, i) => (
            <div key={s.id} className={`st-vid ${s.status}`}>
              <div className="st-vid__media">
                {s.clip ? <video src={fileUrl(p, s.clip, s.cost ?? 1)} controls preload="metadata" /> : s.startFrame ? <img src={fileUrl(p, s.startFrame)} alt="" /> : <span>{s.status === 'running' ? 'Gerando…' : 'aguardando'}</span>}
              </div>
              <div className="st-vid__info">
                <strong>
                  {s.status === 'done' ? <CheckCircle2 size={14} className="okc" /> : null} {i + 1}. {s.title}
                </strong>
                <small>
                  {s.duration}s · {MODE[s.frameMode].label}
                  {s.cost != null ? ` · custou ${usd(s.cost)}` : ''}
                </small>
                {s.status === 'running' && (
                  <div className="st-meter__bar">
                    <i style={{ width: `${s.progress ?? 5}%` }} />
                  </div>
                )}
                {s.status === 'running' && <small>{s.detail || 'enviando…'}</small>}
                {s.error && <small className="bad">{s.error}</small>}
                {(s as Shot & { warnings?: string[] }).warnings?.map((w) => (
                  <small key={w} className="st-warn">
                    ⚠ {w}
                  </small>
                ))}
                {(s.status === 'error' || s.status === 'done') && (
                  <button className="btn btn--sm" disabled={!!busy || p.active || !p.budget.approvedAt} onClick={() => redo(s, i)}>
                    <RotateCcw size={13} /> Refazer (cobra de novo)
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      <StageFooter stage="Vídeos" next="Edição" label="Ir para a edição" disabled={done === 0} onApprove={async () => useStudio.getState().setStage('edit')} />
    </div>
  )
}
