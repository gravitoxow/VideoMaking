import { Lightbulb, Sparkles, Trash2, Upload, UserRound } from 'lucide-react'
import { useRef, useState } from 'react'
import { call, fileUrl, readFileAsDataUrl, useStudio, type Project, type Ref } from './api'
import { Field, Notice, Spin, StageFooter, StaleNotice, TextField, useApi } from './ui'

const approve = (run: ReturnType<typeof useApi>['run'], stage: string, next: string) => async () => {
  await run('Salvando', 'PUT', '/fields', { approved: { [stage]: true } })
  useStudio.getState().setStage(next as never)
}

// ---------------- 1. Ideia ----------------
export function IdeaStage({ p }: { p: Project }) {
  const { busy, run, act } = useApi()
  const [ideas, setIdeas] = useState<{ title: string; logline: string; why: string }[]>([])
  const [seed, setSeed] = useState('')
  const save = (idea: Partial<Project['idea']>) => run('Salvando', 'PUT', '/fields', { idea })
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Qual é a ideia?</h3>
        <p className="st-sub">Escreva do seu jeito, mesmo que seja só uma frase. Se não tiver ideia, peça sugestões ao Diretor.</p>
        <div className="st-grid">
          <Field label="Título do projeto">
            <TextField value={p.title} onSave={(v) => run('Salvando', 'PUT', '/fields', { title: v })} />
          </Field>
          <Field label="Formato">
            <select value={p.idea.aspect} onChange={(e) => save({ aspect: e.target.value })}>
              <option value="16:9">Horizontal 16:9 (YouTube)</option>
              <option value="9:16">Vertical 9:16 (Shorts/Reels)</option>
            </select>
          </Field>
          <Field label="Duração alvo">
            <select value={p.idea.targetSeconds} onChange={(e) => save({ targetSeconds: Number(e.target.value) })}>
              {[...new Set([10, 15, 30, 45, 60, 90, 120, 180, 300, 600, p.idea.targetSeconds])].sort((a, b) => a - b).map((s) => (
                <option key={s} value={s}>
                  {s < 60 ? `${s} segundos` : `${Math.round(s / 6) / 10} min`.replace('.', ',')}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tom / gênero" hint="ex.: suspense, fofo, ficção científica">
            <TextField value={p.idea.tone} onSave={(v) => save({ tone: v })} />
          </Field>
          <Field label="Falas" hint="Idioma do que os personagens dizem">
            <select value={p.idea.language || 'pt-BR'} onChange={(e) => save({ language: e.target.value })}>
              <option value="pt-BR">Português</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
              <option value="none">Sem falas (só imagem e som)</option>
            </select>
          </Field>
        </div>
        <Field label="Sua ideia" wide>
          <TextField area rows={5} value={p.idea.text} onSave={(v) => save({ text: v })} placeholder="Ex.: um robô zelador cuida da última lâmpada acesa de uma cidade vazia…" />
        </Field>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy} onClick={() => act('Diretor pensando', async () => setIdeas((await call<{ ideas: typeof ideas }>('POST', `/projects/${p.id}/director/ideas`, { seed })).ideas))}>
            <Spin on={busy === 'Diretor pensando'} /> <Lightbulb size={15} /> Sugerir 3 ideias
          </button>
          <input className="st-seed" placeholder="(opcional) numa direção: terror, animais, espaço…" value={seed} onChange={(e) => setSeed(e.target.value)} />
        </div>
        {ideas.length > 0 && (
          <div className="st-ideas">
            {ideas.map((i) => (
              <div key={i.title} className="st-idea">
                <strong>{i.title}</strong>
                <p>{i.logline}</p>
                <small>{i.why}</small>
                <button className="btn btn--sm" onClick={() => save({ text: `${i.title}: ${i.logline}` }).then(() => run('Salvando', 'PUT', '/fields', { title: i.title }))}>
                  Usar esta
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="st-card">
        <h3>Logline e premissa</h3>
        <p className="st-sub">O Diretor resume a história em uma frase e avisa de riscos para fazer em IA.</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !p.idea.text.trim()} onClick={() => run('Diretor escrevendo', 'POST', '/director/develop')}>
            <Spin on={busy === 'Diretor escrevendo'} /> <Sparkles size={15} /> Desenvolver ideia
          </button>
        </div>
        {p.idea.logline && (
          <div className="st-quote">
            <b>{p.idea.logline}</b>
            {p.idea.premise && <p>{p.idea.premise}</p>}
          </div>
        )}
        {!!p.idea.suggestedSeconds && p.idea.suggestedSeconds !== p.idea.targetSeconds && (
          <Notice>
            <div className="st-banner">
              <span>
                O Diretor acha que esta história funciona melhor com ~{p.idea.suggestedSeconds < 60 ? `${p.idea.suggestedSeconds} s` : `${Math.round(p.idea.suggestedSeconds / 6) / 10} min`} (agora: {p.idea.targetSeconds < 60 ? `${p.idea.targetSeconds} s` : `${p.idea.targetSeconds / 60} min`}).
              </span>
              <button className="btn btn--sm" onClick={() => save({ targetSeconds: p.idea.suggestedSeconds ?? p.idea.targetSeconds })}>
                Usar a sugestão
              </button>
            </div>
          </Notice>
        )}
        {p.idea.warnings?.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
      </div>
      <StageFooter stage="Ideia" next="Roteiro" disabled={!p.idea.text.trim() || !!busy} onApprove={approve(run, 'idea', 'script')} />
    </div>
  )
}

// ---------------- 2. Roteiro ----------------
export function ScriptStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const [fb, setFb] = useState('')
  return (
    <div className="st-stack">
      <div className="st-card">
        <h3>Roteiro</h3>
        <p className="st-sub">Escrito para ser filmado em blocos de até 15 s: poucos personagens, poucos cenários, ações visíveis. Você pode editar à mão ou colar o seu.</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy} onClick={() => run('Diretor escrevendo', 'POST', '/director/script', {})}>
            <Spin on={busy === 'Diretor escrevendo'} /> <Sparkles size={15} /> {p.script ? 'Novo rascunho' : 'Escrever rascunho'} <em className="st-tag">modelo rápido</em>
          </button>
          <button className="btn btn--primary" disabled={!!busy || !p.script} onClick={() => run('Diretor refinando', 'POST', '/director/scriptFinal', {})}>
            <Spin on={busy === 'Diretor refinando'} /> <Sparkles size={15} /> Refinar versão final <em className="st-tag">modelo forte</em>
          </button>
          <button className="btn" disabled={!!busy || !p.script} onClick={() => run('Diretor revisando', 'POST', '/director/scriptReview')}>
            <Spin on={busy === 'Diretor revisando'} /> Pedir revisão (script doctor)
          </button>
        </div>
        <TextField area rows={22} mono value={p.script} onSave={(v) => run('Salvando', 'PUT', '/fields', { script: v })} placeholder="O roteiro aparece aqui." />
        {p.script && (
          <div className="st-actions">
            <input className="st-seed" placeholder="Notas para reescrever (ex.: final mais triste, menos diálogo)" value={fb} onChange={(e) => setFb(e.target.value)} />
            <button className="btn" disabled={!!busy || !fb.trim()} onClick={() => run('Diretor escrevendo', 'POST', '/director/script', { feedback: `${fb}\n\nVERSÃO ATUAL:\n${p.script}` }).then(() => setFb(''))}>
              Reescrever com estas notas
            </button>
          </div>
        )}
      </div>
      {p.scriptReview && (
        <div className="st-card">
          <h3>Revisão do Diretor</h3>
          <pre className="st-pre">{p.scriptReview}</pre>
          <button className="btn btn--sm" onClick={() => setFb(p.scriptReview ?? '')}>
            Usar a revisão como notas de reescrita
          </button>
        </div>
      )}
      <StageFooter stage="Roteiro" next="Personagens" disabled={!p.script.trim() || !!busy} onApprove={approve(run, 'script', 'bible')} />
    </div>
  )
}

// ---------------- 3. Bíblia ----------------
function RefCard({ p, r }: { p: Project; r: Ref }) {
  const { busy, run } = useApi()
  const base = useRef<HTMLInputElement>(null)
  const put = (patch: Partial<Ref>) => run('Salvando', 'PUT', `/refs/${r.code}`, patch)
  return (
    <div className="st-ref">
      <div className="st-ref__head">
        <span className="st-code">{r.code}</span>
        {r.imageOutdated && (
          <span className="st-chip warn" data-tip="A descrição mudou depois que a imagem foi feita. Refaça a imagem na etapa Imagens.">
            imagem desatualizada
          </span>
        )}
        <select value={r.kind} onChange={(e) => put({ kind: e.target.value as Ref['kind'] })}>
          <option value="character">Personagem</option>
          <option value="location">Cenário</option>
          <option value="prop">Objeto</option>
        </select>
        <TextField value={r.name} onSave={(v) => put({ name: v })} />
        <button className="icon-btn danger" aria-label="Remover" onClick={() => run('Removendo', 'DELETE', `/refs/${r.code}`)}>
          <Trash2 size={15} />
        </button>
      </div>
      <Field label="O que é (para você)">
        <TextField area rows={2} value={r.description} onSave={(v) => put({ description: v })} />
      </Field>
      <Field label="Descrição fixa (vai igual em todo prompt, em inglês)" hint="Idade, rosto, cabelo, roupa fixa. É o que mantém o personagem igual nos blocos.">
        <TextField area rows={3} value={r.lock} onSave={(v) => put({ lock: v })} />
      </Field>
      <Field label="Prompt da imagem de referência (inglês)">
        <TextField area rows={3} value={r.imagePrompt} onSave={(v) => put({ imagePrompt: v })} />
      </Field>
      {r.kind === 'character' && (
        <div className="st-base">
          {r.baseImage ? <img src={fileUrl(p, r.baseImage)} alt="" /> : <UserRound size={18} />}
          <span>{r.baseImage ? 'Foto base enviada: o rosto será mantido.' : 'Opcional: envie uma foto base para manter o rosto.'}</span>
          <button className="btn btn--sm" onClick={() => base.current?.click()} disabled={!!busy}>
            <Upload size={13} /> Foto base
          </button>
          <input ref={base} type="file" accept="image/*" hidden onChange={async (e) => e.target.files?.[0] && run('Enviando', 'POST', `/refs/${r.code}/upload`, { as: 'base', dataUrl: await readFileAsDataUrl(e.target.files[0]) })} />
        </div>
      )}
    </div>
  )
}

export function BibleStage({ p }: { p: Project }) {
  const { busy, run, act } = useApi()
  const [code, setCode] = useState('')
  const [library,setLibrary]=useState<{project:string;title:string;code:string;name:string;image:string}[]>()
  return (
    <div className="st-stack">
      <StaleNotice p={p} which="bible" />
      <div className="st-card">
        <button className="btn btn--soft" disabled={!!busy} onClick={()=>act('Abrindo biblioteca',async()=>setLibrary(await call('GET','/library')))}>Biblioteca · reutilizar referências grátis</button>
        {library && <div className="st-actions">{library.filter(x=>x.project!==p.id).map(x=>
          <button className="btn" key={x.project+x.code} disabled={!!busy||p.refs.some(r=>r.code===x.code)} onClick={()=>run('Copiando','POST','/reuse',{project:x.project,code:x.code})}>
            <img width="36" height="32" alt="" src={'/local-api/studio/projects/'+x.project+'/file?p='+encodeURIComponent(x.image)}/>{x.name} · {x.title}
          </button>)}
          {!library.some(x=>x.project!==p.id)&&<p>Quando outro projeto tiver imagens, elas aparecerão aqui.</p>}
        </div>}
      </div>
      <div className="st-card">
        <h3>Estilo do filme</h3>
        <p className="st-sub">Uma linha de visual que vale para tudo (lente, luz, paleta). Entra em todas as imagens.</p>
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !p.script} onClick={() => run('Diretor criando a bíblia', 'POST', '/director/bible')}>
            <Spin on={busy === 'Diretor criando a bíblia'} /> <Sparkles size={15} /> {p.refs.length ? 'Refazer bíblia com o Diretor' : 'Criar bíblia com o Diretor'}
          </button>
        </div>
        <div className="st-grid">
          <Field label="Look (inglês)">
            <TextField area rows={2} value={p.style.look} onSave={(v) => run('Salvando', 'PUT', '/fields', { style: { look: v } })} />
          </Field>
          <Field label="Evitar (inglês)">
            <TextField area rows={2} value={p.style.negative} onSave={(v) => run('Salvando', 'PUT', '/fields', { style: { negative: v } })} />
          </Field>
        </div>
      </div>
      <div className="st-refs">
        {p.refs.map((r) => (
          <RefCard key={r.code} p={p} r={r} />
        ))}
      </div>
      <div className="st-actions">
        <input className="st-seed" placeholder="Código novo (ex.: MARIA)" value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn" disabled={!code.trim() || !!busy} onClick={() => run('Adicionando', 'POST', '/refs', { code, name: code }).then(() => setCode(''))}>
          Adicionar personagem/cenário
        </button>
      </div>
      <StageFooter stage="Personagens e cenários" next="Shots" disabled={!p.refs.length || !!busy} onApprove={approve(run, 'bible', 'shots')} />
    </div>
  )
}
