import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Eye, ExternalLink, Link2, Pause, Pencil, Play, Plus, RotateCcw, Ruler, ShieldCheck, Sparkles, Trash2, Upload, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { call, fileUrl, rateOf, readFileAsDataUrl, useStudio, type Project, type Ref, type Shot } from './api'
import { VideoModelPicker } from './ModelPicker'
import { Field, LintList, Notice, Spin, StageFooter, StaleNotice, TextField, usd, useApi } from './ui'

const MODE: Record<Shot['frameMode'], { label: string; tip: string }> = {
  start_image: { label: 'Imagem de partida', tip: 'O app cria um quadro inicial com personagem + cenário e usa como primeiro quadro.' },
  prev_last: { label: 'Último quadro do bloco anterior', tip: 'Continuação direta: o primeiro quadro é o último quadro do bloco anterior.' },
  none: { label: 'Só referências', tip: 'Sem primeiro quadro; só as imagens de referência.' },
}

const approve = (run: ReturnType<typeof useApi>['run'], stage: string, next: string) => async () => {
  await run('Salvando', 'PUT', '/fields', { approved: { [stage]: true } })
  const state = useStudio.getState()
  if (state.project?.approved[stage as keyof Project["approved"]]) state.setStage(next as never)
}

/** Mostra o prompt que vai de verdade para o modelo (com descrição fixa, estilo e "Image N"). */
function PromptPreview({ p, s }: { p: Project; s: Shot }) {
  const [data, setData] = useState<{ prompt: string; refs: { n: number; code: string; name: string }[]; missing: string[]; first: string | null } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    call<NonNullable<typeof data>>('GET', `/projects/${p.id}/shots/${s.id}/preview`).then(setData, (e) => setErr(String(e.message ?? e)))
  }, [p.id, s.id, s.prompt, s.refs, s.frameMode, p.style.look, p.updatedAt])
  if (err) return <small className="bad">{err}</small>
  if (!data) return <small>carregando…</small>
  return (
    <div className="st-preview">
      <div className="st-chips">
        {data.first && <span className="st-chip">1º quadro: {data.first === 'prev_last' ? 'último quadro do bloco anterior' : 'imagem de partida'}</span>}
        {data.refs.map((r) => (
          <span key={r.code} className="st-chip ok">
            Image {r.n} = {r.code}
          </span>
        ))}
        {data.missing.map((c) => (
          <span key={c} className="st-chip warn" data-tip="Ainda sem imagem: gere na etapa Imagens">
            {c} sem imagem
          </span>
        ))}
      </div>
      <pre className="st-pre mono">{data.prompt}</pre>
    </div>
  )
}

// ---------------- 4. Shots ----------------
function ShotChat({s}:{s:Shot}) {
  const {busy,run}=useApi()
  const [request,setRequest]=useState('')
  const last=s.thread?.at(-1)
  const patch:Partial<Shot>={}
  if(last?.prompt.trim() && last.prompt!==s.prompt) patch.prompt=last.prompt
  for(const key of ['summary','dialogue'] as const) {
    if(last?.[key]!==undefined && last[key]!==s[key]) patch[key]=last[key]
  }
  if(last?.duration && last.duration!==s.duration) patch.duration=last.duration
  return <details className="st-card">
    <summary style={{cursor:'pointer'}}>Conversar com o Diretor · ajustar este plano</summary>
    {s.thread?.map((t,i)=><div key={i}><strong>{t.question}</strong><p>{t.reply}</p></div>)}
    {!!Object.keys(patch).length && <div>
      {patch.duration && <p>Duração {s.duration}s → {patch.duration}s</p>}
      {patch.dialogue!==undefined && <p>Fala · {patch.dialogue || 'Remover'}</p>}
      {patch.summary && <p>{patch.summary}</p>}
      {patch.prompt && <pre className="st-pre">{patch.prompt}</pre>}
      <button className="btn" disabled={!!busy} onClick={()=>run('Aplicando','PUT','/shots/'+s.id,patch)}>Aplicar ao plano sem gerar vídeo</button>
    </div>}
    <textarea style={{width:'100%'}} maxLength={1200} value={request} onChange={e=>setRequest(e.target.value)} placeholder="Encurte para 8s e troque a fala por “Corre!”" />
    <button className="btn btn--soft" disabled={!!busy||!request.trim()} onClick={async()=>{
      await run('Consultando o Diretor','POST','/director/consult',{shotId:s.id,feedback:request.trim()})
      if(useStudio.getState().project?.shots.find(x=>x.id===s.id)?.thread?.at(-1)?.question===request.trim())setRequest('')
    }}>Enviar · usa créditos do Diretor</button>
  </details>
}

function ShotCard({ p, s, i, open, setOpen }: { p: Project; s: Shot; i: number; open: boolean; setOpen: (v: boolean) => void }) {
  const { run } = useApi()
  const dialog = useStore((x) => x.dialog)
  const [preview, setPreview] = useState(false)
  const put = (patch: Partial<Shot>) => run('Salvando', 'PUT', `/shots/${s.id}`, patch)
  const running = s.status === 'running'
  const issues = p.lint.filter((x) => x.id === s.id)
  const worst = issues.some((x) => x.severity === 'alta') ? 'alta' : issues.some((x) => x.severity === 'media') ? 'media' : issues.length ? 'baixa' : ''
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [open])
  const durations = p.durations?.length ? p.durations : [5, 10, 15]
  const move = (d: number) => {
    const ids = p.shots.map((x) => x.id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run('Movendo', 'POST', '/shots/reorder', { ids })
  }
  async function remove() {
    if (s.status === 'done') {
      const ok = await dialog({ title: `Remover o bloco ${i + 1}?`, message: 'Este bloco já foi gerado (e pago). Ele sai do filme; o vídeo continua na Galeria.', confirmLabel: 'Remover do filme', danger: true })
      if (!ok) return
    }
    run('Removendo', 'DELETE', `/shots/${s.id}`)
  }
  return (
    <>
      {s.frameMode === 'prev_last' && i > 0 && (
        <div className="st-link">
          <Link2 size={13} /> continua do último quadro do bloco {i}
        </div>
      )}
      <div className={`st-shot ${s.status} ${open ? 'open' : ''}`} ref={ref}>
        <div className="st-shot__head" onClick={() => setOpen(!open)} role="button" aria-expanded={open}>
          <span className="st-n">{i + 1}</span>
          <div className="st-shot__title">
            <strong>
              {s.title}
              {s.status === 'done' && <CheckCircle2 size={13} className="okc" />}
            </strong>
            <small>{s.summary}</small>
          </div>
          {worst && (
            <span className={`st-sev ${worst}`} data-tip={issues.map((x) => x.problem).join('\n')}>
              <AlertTriangle size={11} /> {issues.length}
            </span>
          )}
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
            <ShotChat s={s} />
            {issues.length > 0 && <LintList issues={issues} />}
            {s.status === 'done' && <Notice>Este bloco já foi gerado. Pode mudar o que quiser: para valer no vídeo, use "Refazer" na etapa Vídeos (cobra de novo).</Notice>}
            <div className="st-grid">
              <Field label="Título">
                <TextField value={s.title} onSave={(v) => put({ title: v })} />
              </Field>
              <Field label="Cena (igual em todos os blocos dela)">
                <TextField value={s.scene} onSave={(v) => put({ scene: v })} />
              </Field>
              <Field label="Duração" hint={durations.length < 14 ? 'Só as durações que o modelo de vídeo faz' : undefined}>
                <select value={s.duration} disabled={running} onChange={(e) => put({ duration: Number(e.target.value) })}>
                  {[...new Set([...durations, s.duration])].sort((a, b) => a - b).map((d) => (
                    <option key={d} value={d} disabled={!durations.includes(d)}>
                      {d} s
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Primeiro quadro">
                <select value={s.frameMode} disabled={running} onChange={(e) => put({ frameMode: e.target.value as Shot['frameMode'], startImage: e.target.value === 'start_image' ? (s.startImage ?? { prompt: s.summary, refs: s.refs }) : undefined })}>
                  {(Object.keys(MODE) as Shot['frameMode'][]).map((m) => (
                    <option key={m} value={m} disabled={m === 'prev_last' && i === 0}>
                      {MODE[m].label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="st-check">
              <input type="checkbox" checked={s.audio} disabled={running} onChange={(e) => put({ audio: e.target.checked })} /> Gerar áudio neste bloco (fala/som)
            </label>
            <Field label="Referências usadas neste bloco" hint="A imagem de quem aparece vai junto: é isso que mantém o rosto igual.">
              <div className="st-chips">
                {p.refs.map((r) => (
                  <button key={r.code} className={`st-chip pick ${s.refs.includes(r.code) ? 'on' : ''}`} disabled={running} onClick={() => put({ refs: s.refs.includes(r.code) ? s.refs.filter((c) => c !== r.code) : [...s.refs, r.code] })}>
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
            <div className="st-actions">
              <button className="btn btn--sm" onClick={() => setPreview(!preview)}>
                <Eye size={13} /> {preview ? 'Esconder' : 'Ver'} o prompt final que vai para a IA
              </button>
            </div>
            {preview && <PromptPreview p={p} s={s} />}
            <div className="st-grid">
              <Field label="Fala (opcional)" hint="Vira legenda no arquivo .srt do filme">
                <TextField value={s.dialogue} onSave={(v) => put({ dialogue: v })} />
              </Field>
              <Field label="Para a edição (textos, sons, música)">
                <TextField area rows={2} value={s.postNotes} onSave={(v) => put({ postNotes: v })} />
              </Field>
            </div>
            <div className="st-actions">
              <button className="icon-btn" aria-label="Subir" onClick={() => move(-1)} disabled={running || i === 0}>
                <ArrowUp size={15} />
              </button>
              <button className="icon-btn" aria-label="Descer" onClick={() => move(1)} disabled={running || i === p.shots.length - 1}>
                <ArrowDown size={15} />
              </button>
              <button className="btn btn--sm danger" disabled={running} onClick={remove}>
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
  const [openId, setOpenId] = useState<string | null>(null)
  const total = p.shots.reduce((a, s) => a + s.duration, 0)
  const dialog=useStore(s=>s.dialog)
  const [error,setError]=useState('')
  const unfinished=!!p.pendingPlan || !!p.continuation
  async function generate(){
    if(!p.continuation && p.shots.some(s=>s.status==='todo'&&!s.startFrame) &&
      !await dialog({title:'Gerar novos planos?',message:'O Diretor pode substituir os planos de IA sem mídia. Planos manuais, quadros enviados e vídeos ficam preservados. Esta consulta usa créditos.',confirmLabel:'Gerar com IA'}))return
    setError('')
    const st=useStudio.getState()
    st.setBusy('Diretor planejando')
    try {
      const {project}=await call<{project:Project}>('POST','/projects/'+p.id+'/director/shots',{})
      if(useStudio.getState().projectId===p.id) st.set(project)
    } catch(e) {
      setError(e instanceof Error?e.message:'Falha ao planejar')
      await st.refresh()
    } finally {st.setBusy(null)}
  }
  async function addManual(){
    await run('Adicionando','POST','/shots',{refs:[],frameMode:'none'})
    const after=useStudio.getState().project
    if(after?.id===p.id && after.shots.length>p.shots.length)setOpenId(after.shots.at(-1)?.id??null)
  }
  const rn = p.reviewNotes as { issues?: { shot: number; severity: string; problem: string; fix: string }[]; summary?: string; ok?: boolean }
  const issues = rn.issues ?? []
  const high = p.lint.filter((x) => x.severity === 'alta').length
  const durationIssues = p.lint.some((x) => x.code === 'duration')
  return (
    <div className="st-stack">
      <StaleNotice p={p} which="shots" />
      <div className="st-card">
        <h3>Planos do roteiro</h3>
        <p className="st-sub">Cada consulta ao Diretor usa créditos e cria até seis planos. Você também pode escrever cada plano à mão.</p>
        {!p.script.trim() && <Notice>Escreva ou cole seu roteiro para usar o Diretor.</Notice>}
        {error && <div role="alert"><Notice tone="bad">{error}</Notice></div>}
        {busy==='Diretor planejando' && <div role="status"><Notice>O Diretor está lendo o roteiro e a bíblia para planejar as cenas…</Notice></div>}
        {p.continuation && <Notice tone="warn">{p.shots.length} planos na lista · {total}s de {p.idea.targetSeconds}s. O roteiro ainda não terminou. Continue com o Diretor ou conclua manualmente.</Notice>}
        <div className="st-actions">
          <button className="btn btn--primary" disabled={!!busy || !p.script.trim() || !!p.pendingPlan} onClick={generate}>
            <Spin on={busy === 'Diretor planejando'} /> <Sparkles size={15} /> {p.continuation ? 'Continuar com o Diretor' : 'Gerar planos com o Diretor'}
          </button>
          <button className="btn" disabled={!!busy || !p.shots.length} onClick={() => run('Diretor revisando', 'POST', '/director/shotsReview')} data-tip="Um supervisor de continuidade (IA) lê a shot list inteira. Custa uma chamada do Diretor.">
            <Spin on={busy === 'Diretor revisando'} /> Revisão do Diretor (IA)
          </button>
          <button className="btn" disabled={!!busy} onClick={addManual}>
            <Plus size={14} /> Adicionar plano manual
          </button>
          {p.shots.length > 0 && (
            <span className="st-total">
              {p.shots.length} blocos · {Math.floor(total / 60)}min {total % 60}s · vídeos {p.estimate.priceUnknown ? 'com preço desconhecido' : `≈ ${usd(p.estimate.videosAll)}`} a {p.budget.resolution}
            </span>
          )}
        </div>
        {p.pendingPlan && <Notice tone="warn">Há {p.pendingPlan.shots.length} planos antigos salvos em separado. Confira as cenas antes de usar.
          {p.pendingPlan.shots.map(s=><p key={s.id}>{s.title} · {s.duration}s</p>)}
          <button className="btn" disabled={!!busy} onClick={()=>run('Recuperando','POST','/adopt-plan')}>Adicionar à lista sem gerar</button>
          <button className="btn" disabled={!!busy} onClick={async()=>{if(await dialog({title:'Descartar lote salvo?',message:'Os planos visíveis continuam no projeto.',confirmLabel:'Descartar'}))await run('Descartando','POST','/discard-plan')}}>Descartar lote</button>
        </Notice>}
        {p.continuation && <button className="btn" disabled={!!busy} onClick={()=>run('Finalizando','POST','/discard-plan')}>Concluir planejamento manualmente</button>}
        {p.shotNotes && p.shotNotes.length > 3 && <Notice>{p.shotNotes}</Notice>}
      </div>
      {p.shots.length > 0 && (
        <div className="st-card">
          <h3>
            <ShieldCheck size={18} /> Checagem automática <span className="st-chip ok">grátis · na hora</span>
          </h3>
          <p className="st-sub">Confere continuidade, códigos, durações do modelo, tempos do prompt e texto em cena a cada mudança, antes de gastar qualquer centavo.</p>
          <LintList issues={p.lint} onOpen={setOpenId} empty={<><CheckCircle2 size={15} /> Nenhum problema encontrado.</>} />
          {durationIssues && (
            <div className="st-actions">
              <button className="btn btn--sm btn--soft" disabled={!!busy} onClick={() => run('Ajustando', 'POST', '/shots/fit')}>
                <Ruler size={13} /> Ajustar durações ao modelo (reescala os tempos dos prompts)
              </button>
            </div>
          )}
        </div>
      )}
      {(rn.summary || issues.length > 0) && (
        <div className="st-review">
          <strong>{issues.length ? 'Revisão do Diretor: pontos de atenção' : 'Revisão do Diretor: continuidade OK'}</strong>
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
      <div className="st-shots">
        {p.shots.map((s, i) => (
          <ShotCard key={s.id} p={p} s={s} i={i} open={openId === s.id} setOpen={(v) => setOpenId(v ? s.id : null)} />
        ))}
      </div>
      {p.shots.some(s=>!s.prompt.trim()) && <Notice tone="warn">Preencha o prompt de cada plano manual antes de aprovar.</Notice>}
      <StageFooter stage={high ? `Shots · ${high} problema(s) grave(s)` : 'Shots'} next="Imagens" disabled={!p.shots.length || unfinished || !!busy || high>0 || p.shots.some(s=>!s.prompt.trim())} onApprove={approve(run, 'shots', 'images')} />
    </div>
  )
}

// ---------------- Orçamento (usado em Imagens e Vídeos) ----------------
export function BudgetCard({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [limit, setLimit] = useState(String(p.budget.limit || p.estimate.suggested || 1))
  const [res, setRes] = useState(p.budget.resolution)
  const [audio, setAudio] = useState(p.budget.audio)
  const [first, setFirst] = useState(p.budget.reviewFirst)
  const [each, setEach] = useState(p.budget.reviewEach)
  const dialog = useStore((s) => s.dialog)
  const approved = !!p.budget.approvedAt
  const pct = p.budget.limit ? Math.min(100, (p.spent / p.budget.limit) * 100) : 0
  const lim = Number(limit)
  const vmodels = useStudio((s) => s.videoModels)
  const settings = useStudio((s) => s.settings)
  const vmodel = vmodels.find((m) => m.id === settings?.videoModel)
  const resOptions = vmodel?.resolutions.length ? vmodel.resolutions : ['480p', '720p', '1080p']
  const costs=p.shots.filter(s=>s.status!=='done' && (!s.jobId || s.jobFailed)).map(s=>{
    if (res===p.budget.resolution) return p.quotes[s.id]?.price
    const rate=rateOf(vmodels.find(m=>m.id===(s.videoModel||settings?.videoModel)),res)
    return rate==null ? null : s.duration*rate
  })
  if (p.estimate.uncovered) {
    const rate = rateOf(vmodel, res)
    costs.push(res === p.budget.resolution ? p.estimate.forecast : rate == null ? null : rate * p.estimate.uncovered)
  }
  const vids=(res === p.budget.resolution && p.estimate.priceUnknown) || costs.some(c=>c==null)?null:costs.reduce<number>((a,c)=>a+(c??0),0)
  const need = p.spent + p.estimate.images + (vids ?? 0)
  const short = lim > 0 && need > lim + 1e-9
  async function approveBudget() {
    const ok = await dialog({
      title: `Aprovar orçamento de ${usd(lim)}?`,
      message: `O Estúdio poderá gastar até ${usd(lim)} neste projeto no total (já gasto: ${usd(p.spent)}) sem perguntar de novo a cada item. Os limites diário e por vídeo, o bloqueio de duplicatas e a regra de nunca reenviar sozinho continuam valendo. Você pode pausar a qualquer momento.`,
      confirmLabel: `Aprovar ${usd(lim)}`,
    })
    if (ok) run('Salvando', 'POST', '/budget', { limit: lim, resolution: res, audio, reviewFirst: first, reviewEach: each })
  }
  return (
    <div className={`st-card st-budget ${approved ? 'ok' : ''}`}>
      <h3>Orçamento do projeto {approved && <span className="st-chip ok">aprovado</span>}</h3>
      <p className="st-sub">
        Você aprova uma vez o total do projeto. Depois o Estúdio gera sozinho até esse limite e para quando acabar.
        <br />
        Já gasto <b>{usd(p.spent)}</b> (Diretor {usd(p.estimate.byKind?.llm ?? 0)} · imagens {usd(p.estimate.byKind?.image ?? 0)} · vídeos {usd(p.estimate.byKind?.video ?? 0)}) · falta ≈ imagens {usd(p.estimate.images)} + vídeos a {res} {vids == null ? '(preço deste modelo desconhecido: escolha outro modelo para gerar)' : usd(vids)}.
      </p>
      <div className="st-grid">
        <Field label="Limite total do projeto (US$)" hint={`Sugestão: ${usd(p.estimate.suggested)} (o que falta + 15% para refazer algum bloco)`}>
          <input type="number" min={0.5} step={0.5} value={limit} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        <Field label="Qualidade dos vídeos" hint="480p = menor resolução · 720p = bom · 1080p = final">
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
      {short && <Notice tone="warn">Com {usd(lim)} provavelmente não dá para terminar (precisa de ≈ {usd(need)} no total). O Estúdio para quando o limite acabar.</Notice>}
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
        <button className="btn btn--primary" disabled={!!busy || !(lim > 0)} onClick={approveBudget}>
          {approved ? 'Atualizar orçamento' : 'Aprovar orçamento'}
        </button>
        {!approved && <small>Nada é gerado antes disso.</small>}
      </div>
    </div>
  )
}

// ---------------- 5. Imagens ----------------
function Thumb({ p, rel, label, sub, editPath, onUpload, onGen, onClear, state, err, warn }: { p: Project; rel?: string; label: string; sub?: string; editPath:string; onUpload: (d: string) => void; onGen: () => void; onClear?: () => void; state?: string; err?: string; warn?: string }) {
  const inp = useRef<HTMLInputElement>(null)
  const { busy,run } = useApi()
  const [change,setChange]=useState('')
  const cost=useStudio(x=>editPath.startsWith('/shots/') && x.settings?.frameProvider ? x.settings.frameCostUsd : x.settings?.imageCostUsd)
  return (
    <div className={`st-img ${state === 'running' ? 'running' : ''}`}>
      <div className="st-img__pic">{rel ? <img src={fileUrl(p, rel)} alt={label} /> : <span>{state === 'running' ? 'Gerando…' : 'sem imagem'}</span>}</div>
      <strong>{label}</strong>
      {sub && <small>{sub}</small>}
      {rel && <details key={rel} style={{width:'100%'}}>
        <summary style={{cursor:'pointer'}}>Ajustar imagem</summary>
        <textarea style={{width:'100%'}} maxLength={1200} placeholder="Mude só a cor da camisa para azul" value={change} onChange={e=>setChange(e.target.value)} />
        <small>Usa a imagem atual e substitui só este item.</small>
        <button className="btn btn--sm" disabled={!!busy||!p.budget.approvedAt||!change.trim()} onClick={()=>run('Ajustando imagem','POST',editPath,{change:change.trim()})}>Aplicar · {cost!=null?usd(cost):'usa créditos'}</button>
      </details>}
      {warn && <small className="st-warn">⚠ {warn}</small>}
      {err && <small className="bad">{err}</small>}
      <div className="st-actions">
        <button className="btn btn--sm" disabled={!!busy || !p.budget.approvedAt} onClick={onGen} data-tip={p.budget.approvedAt ? 'Gera com a IA (cobra do orçamento)' : 'Aprove o orçamento primeiro'}>
          <Sparkles size={13} /> {rel ? 'Refazer' : 'Gerar'}
        </button>
        <button className="btn btn--sm" onClick={() => inp.current?.click()} data-tip="Use uma imagem sua (PNG, JPG ou WEBP)">
          <Upload size={13} /> Enviar
        </button>
        {rel && onClear && (
          <button className="icon-btn" aria-label="Remover" onClick={onClear}>
            <XCircle size={14} />
          </button>
        )}
        <input ref={inp} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => e.target.files?.[0] && onUpload(await readFileAsDataUrl(e.target.files[0]))} />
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
        <span>
          {p.run.state === 'running' ? <Spin on /> : null} {p.run.detail}
        </span>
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

export function ImagesStage({ p,chooseModel }: { p: Project; chooseModel:(target:'image'|'frame')=>void }) {
  const cfg=useStudio(s=>s.settings)
  const { busy, run } = useApi()
  const missing = p.refs.filter((r) => !r.image).length + p.shots.filter((s) => s.frameMode === 'start_image' && !s.startFrame).length
  const starts = p.shots.map((s, i) => ({ s, i })).filter((x) => x.s.frameMode === 'start_image')
  return (
    <div className="st-stack">
      <BudgetCard p={p} />
      <div className="st-card">
        <h3>Imagens da bíblia</h3>
        <button className="btn btn--soft" disabled={!!busy} onClick={()=>chooseModel('image')}>Elementos · {cfg?.imageProvider==='gemini'?cfg.imageModelGemini:cfg?.imageModelOpenrouter}</button>
        <button className="btn btn--soft" disabled={!!busy} onClick={()=>chooseModel('frame')}>Quadros iniciais · {cfg?.frameProvider?cfg.frameModel:'Mesmo dos elementos'}</button>
        <p className="st-sub">O app usa as descrições e o estilo da bíblia para gerar personagens, cenários e objetos. Depois combina essas referências nos quadros iniciais dos planos.</p>
        <div className="st-actions">
          {!!p.estimate.missingRefs && <button className="btn btn--soft" disabled={!!busy || !p.budget.approvedAt} onClick={()=>run('Gerando referências','POST','/run',{task:'images',refsOnly:true})}>Gerar só a bíblia ({p.estimate.missingRefs})</button>}
          <button className="btn btn--primary" disabled={!!busy || !p.budget.approvedAt || !missing} onClick={() => run('Iniciando', 'POST', '/run', { task: 'images' })}>
            <Sparkles size={15} /> Gerar tudo que falta ({missing})
          </button>
          <small>≈ {usd(p.estimate.images)} · uma de cada vez, parando se algo falhar.</small>
        </div>
        <RunBanner p={p} task="images" />
        {!p.refs.length && <Notice>Crie os personagens e cenários na etapa Universo para gerar as referências aqui.</Notice>}
        {(['character','location','prop'] as const).map(kind=>{
          const refs=p.refs.filter(r=>r.kind===kind)
          return refs.length ? <section key={kind}><h4>{{character:'Personagens',location:'Cenários',prop:'Objetos'}[kind]} · {refs.filter(r=>r.image).length}/{refs.length}</h4>
          <div className="st-imgs">
          {refs.map((r: Ref) => (
            <Thumb key={r.code} p={p} rel={r.image} label={`${r.code} · ${r.name}`} sub={r.kind === 'character' ? 'personagem' : r.kind === 'location' ? 'cenário' : 'objeto'} state={r.status} err={r.status === 'error' ? r.error : undefined} warn={r.imageOutdated ? 'a descrição mudou: refaça a imagem' : undefined}
              editPath={'/refs/'+r.code+'/generate'} onUpload={(d) => run('Enviando', 'POST', `/refs/${r.code}/upload`, { as: 'image', dataUrl: d })} onGen={() => run('Gerando imagem', 'POST', `/refs/${r.code}/generate`)} onClear={() => run('Removendo', 'POST', `/refs/${r.code}/clear`)} />
          ))}
        </div></section>:null})}
      </div>
      {starts.length > 0 && (
        <div className="st-card">
          <h3>Quadros de partida dos blocos</h3>
          <p className="st-sub">Usam as imagens acima para compor o primeiro quadro (personagem no cenário, já no enquadramento do bloco). Precisam das referências prontas.</p>
          <div className="st-imgs">
            {starts.map(({ s, i }) => (
              <Thumb key={s.id} p={p} rel={s.startFrame} label={`Bloco ${i + 1}`} sub={s.title} state={s.startStatus} err={s.startStatus === 'error' ? s.error : undefined}
                editPath={'/shots/'+s.id+'/start-frame'} onUpload={(d) => run('Enviando', 'POST', `/shots/${s.id}/upload-start`, { dataUrl: d })} onGen={() => run('Gerando quadro', 'POST', `/shots/${s.id}/start-frame`)} />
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
  const total = p.shots.filter(s=>!s.videoModel&&s.status!=='done').reduce((a, s) => a + s.duration, 0)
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
          {r != null ? `${m?.priceApprox ? '≈ ' : ''}US$ ${r.toFixed(2).replace('.', ',')}/s a ${p.budget.resolution} · ≈ ${usd(r * total)} para ${total}s pendentes neste modelo. ` : 'Preço desconhecido: o Estúdio não gera sem estimativa. '}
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

/** Conferência antes de gerar: tudo o que precisa estar certo, num lugar só. */
function Preflight({ p }: { p: Project }) {
  const go = useStudio((s) => s.setStage)
  const missingImgs = p.refs.filter((r) => !r.image).length + p.shots.filter((s) => s.frameMode === 'start_image' && !s.startFrame).length
  const high = p.lint.filter((x) => x.severity === 'alta').length
  const med = p.lint.filter((x) => x.severity === 'media').length
  const fits = !p.budget.limit || p.estimate.videos <= p.remaining + 1e-9
  const items: { ok: boolean; warn?: boolean; text: string; stage?: Parameters<typeof go>[0] }[] = [
    { ok: !!p.budget.approvedAt, text: p.budget.approvedAt ? `Orçamento aprovado (restam ${usd(p.remaining)})` : 'Aprove o orçamento', stage: 'images' },
    { ok: !p.estimate.priceUnknown, text: p.estimate.priceUnknown ? 'Preço do modelo desconhecido: troque o modelo' : `Vídeos que faltam ≈ ${usd(p.estimate.videos)}${fits ? '' : ' (passa do que resta no orçamento)'}`, warn: !fits },
    { ok: !missingImgs, warn: !!missingImgs, text: missingImgs ? `${missingImgs} imagem(ns) ainda não feita(s) (as de partida são feitas sozinhas; as de referência faltando param o bloco)` : 'Imagens de referência prontas', stage: 'images' },
    { ok: !high, warn: !high && med > 0, text: high ? `${high} problema(s) grave(s) na checagem de continuidade` : med ? `Checagem: ${med} ponto(s) de atenção` : 'Checagem de continuidade sem problemas', stage: 'shots' },
  ]
  return (
    <div className="st-preflight">
      {items.map((x) => (
        <button key={x.text} className={`st-pf ${x.ok ? (x.warn ? 'warn' : 'ok') : 'bad'}`} onClick={() => x.stage && go(x.stage)} disabled={!x.stage}>
          {x.ok && !x.warn ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {x.text}
        </button>
      ))}
    </div>
  )
}

/** Cartão de um bloco na etapa Vídeos: estado, vídeo, e o que fazer em cada tipo de erro. */
function VideoCard({ p, s, i }: { p: Project; s: Shot; i: number }) {
  const { busy, run } = useApi()
  const dialog = useStore((x) => x.dialog)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(s.prompt)
  const paidBefore = s.status === 'done' || !!s.jobId
  const est = p.quotes[s.id]?.price ?? s.estimate ?? 0
  async function redo() {
    const charged = paidBefore || s.uncertain
    const ok = await dialog({
      title: charged ? `Refazer o bloco ${i + 1}?` : `Tentar o bloco ${i + 1} de novo?`,
      message: charged
        ? `Isso envia o bloco de novo e cobra de novo (≈ ${usd(est)}).${s.uncertain ? ' ATENÇÃO: a conexão caiu no envio anterior; confira em openrouter.ai/activity se aquele vídeo não foi criado.' : ''} ${p.shots[i + 1]?.frameMode === 'prev_last' ? 'O bloco seguinte usa o último quadro deste: depois refaça ele também para a emenda ficar perfeita.' : ''}`
        : `O envio anterior não chegou a ser cobrado. Este envio custa ≈ ${usd(est)}.`,
      confirmLabel: charged ? 'Refazer e cobrar' : `Enviar (≈ ${usd(est)})`,
      danger: charged,
    })
    if (ok) run('Iniciando', 'POST', '/run', { task: 'videos', redoShot: s.id })
  }
  async function saveAndRedo() {
    await run('Salvando', 'PUT', `/shots/${s.id}`, { prompt: draft })
    setEditing(false)
    await redo()
  }
  const label = s.status === 'error' && !paidBefore && !s.uncertain ? 'Tentar de novo' : 'Refazer (cobra de novo)'
  return (
    <div className={`st-vid ${s.status} ${s.stale || s.edited ? 'stale' : ''}`}>
      <div className="st-vid__media">
        {s.clip ? <video src={fileUrl(p, s.clip, s.clipAt ?? 1)} controls preload="metadata" poster={s.startFrame ? fileUrl(p, s.startFrame) : undefined} /> : s.startFrame ? <img src={fileUrl(p, s.startFrame)} alt="" /> : <span>{s.status === 'running' ? 'Gerando…' : 'aguardando'}</span>}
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
        {s.status === 'todo' && s.detail && <small>{s.detail}</small>}
        {s.error && (
          <small className="bad">
            {s.error}
            {s.uncertain && (
              <>
                {' '}
                <a href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">
                  Abrir atividade <ExternalLink size={11} />
                </a>
              </>
            )}
          </small>
        )}
        {s.stale && <small className="st-warn">⚠ O bloco anterior foi refeito: o primeiro quadro deste não casa mais. Refaça para a emenda ficar perfeita.</small>}
        {s.edited && <small className="st-warn">⚠ Você mudou este bloco depois de gerar. Refaça para aplicar.</small>}
        {s.warnings?.map((w) => (
          <small key={w} className="st-warn">
            ⚠ {w}
          </small>
        ))}
        {editing && (
          <div className="st-inline">
            <textarea className="mono" rows={7} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <div className="st-actions">
              <button className="btn btn--sm btn--primary" disabled={!!busy || !p.budget.approvedAt} onClick={saveAndRedo}>
                <RotateCcw size={13} /> Salvar e refazer
              </button>
              <button className="btn btn--sm" disabled={!!busy} onClick={() => run('Salvando', 'PUT', `/shots/${s.id}`, { prompt: draft }).then(() => setEditing(false))}>
                Só salvar
              </button>
              <button className="btn btn--sm btn--ghost" onClick={() => (setDraft(s.prompt), setEditing(false))}>
                Cancelar
              </button>
            </div>
          </div>
        )}
        {(s.status === 'error' || s.status === 'done') && !editing && (
          <div className="st-actions">
            <button className="btn btn--sm" disabled={!!busy || !p.budget.approvedAt} onClick={redo}>
              <RotateCcw size={13} /> {label}
            </button>
            <button className="btn btn--sm btn--ghost" disabled={!!busy} onClick={() => (setDraft(s.prompt), setEditing(true))}>
              <Pencil size={13} /> Ajustar prompt
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------- 6. Vídeos ----------------
export function VideosStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const done = p.shots.filter((s) => s.status === 'done').length
  const todo = p.shots.length - done
  const high = p.lint.filter((x) => x.severity === 'alta').length
  const canGo = !!p.budget.approvedAt && todo>0 && !p.active && !high && !p.continuation && !p.pendingPlan
  return (
    <div className="st-stack">
      <VideoModelCard p={p} /><BudgetCard p={p} />
      <div className="st-card">
        <h3>Geração dos vídeos</h3>
        <p className="st-sub">Os blocos saem em ordem. O quadro final mais nítido de cada bloco é extraído sozinho e vira o primeiro quadro do próximo quando a shot list pede. Se algo falhar o Estúdio para e avisa; ele nunca reenvia por conta própria.</p>
        {p.shots.length ? <Preflight p={p} /> : <Notice>Crie os planos antes de verificar a continuidade.</Notice>}
        <div className="st-actions">
          <button className="btn btn--primary btn--lg" disabled={!!busy || !canGo || !!p.estimate.priceUnknown} onClick={() => run('Iniciando', 'POST', '/run', { task: 'videos' })}>
            <Play size={16} /> {done ? 'Continuar geração' : 'Gerar curta'} ({todo} blocos · {p.estimate.priceUnknown ? 'preço desconhecido' : `≈ ${usd(p.estimate.videos)}`})
          </button>
          {!p.budget.approvedAt && <small className="bad">Aprove o orçamento acima para liberar.</small>}
          {!!high && <small className="bad">Resolva os problemas graves da checagem (etapa Shots) antes de gerar.</small>}
        </div>
        <RunBanner p={p} task="videos" />
        <div className="st-vids">
          {p.shots.map((s, i) => (
            <VideoCard key={s.id} p={p} s={s} i={i} />
          ))}
        </div>
      </div>
      <StageFooter stage="Vídeos" next="Edição" label="Ir para a edição" disabled={done === 0} onApprove={async () => useStudio.getState().setStage('edit')} />
    </div>
  )
}
