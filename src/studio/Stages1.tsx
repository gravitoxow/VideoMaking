import {
  ArrowRight,
  BookOpen,
  Box,
  Download,
  FileText,
  FolderOpen,
  Lightbulb,
  MapPin,
  PencilLine,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Wand2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { call, fileUrl, readFileAsDataUrl, useStudio, type Project, type Ref, type ScriptScore, type Stage, type Story } from './api'
import { VoiceBox } from './SoundStage'
import { flushEdits, Field, Notice, Spin, StageFooter, StaleNotice, TextField, useApi } from './ui'
import './writing.css'

const approve = (run: ReturnType<typeof useApi>['run'], stage: Stage, next: Stage) => async () => {
  if (await run('Salvando', 'PUT', '/fields', { approved: { [stage]: true } })) useStudio.getState().setStage(next)
}

function DocumentField({
  initial,
  save,
  label,
  placeholder,
  script = false,
  update,
  busy,
}: {
  initial: string
  save: (v: string) => Promise<Project | undefined>
  label: string
  placeholder: string
  script?: boolean
  update: (v: string) => void
  busy: boolean
}) {
  const [text, setText] = useState(initial)
  const dirty = useRef(false)
  const latest = useRef(initial)
  const onSave = useRef(save)
  const sent = useRef<string | null>(null)
  useEffect(() => {
    onSave.current = save
  })
  useEffect(() => {
    if (!dirty.current) {
      setText(initial)
      latest.current = initial
      dirty.current = false
      update(initial)
    }
  }, [initial, update])
  async function flush() {
    const value = latest.current
    if (!dirty.current || sent.current === value) return
    sent.current = value
    const result = await onSave.current(value)
    if (value === latest.current && result) dirty.current = false
    if (sent.current === value) sent.current = null
  }
  useEffect(() => {
    if (!dirty.current) return
    const timer = setTimeout(flush, 650)
    return () => clearTimeout(timer)
  }, [text])
  return (
    <textarea
      aria-label={label}
      value={text}
      readOnly={busy}
      placeholder={placeholder}
      maxLength={script ? 200000 : 8000}
      className={script ? 'script-paper mono' : 'synopsis'}
      rows={script ? 16 : 5}
      onChange={(e) => {
        const v = e.target.value
        dirty.current = true
        latest.current = v
        setText(v)
        update(v)
      }}
      onBlur={flush}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          void flush()
        }
      }}
    />
  )
}

const storyFields: [keyof Omit<Story, 'beats'>, string, string][] = [
  ['protagonist', 'Protagonista', 'Quem é e o que o torna específico'],
  ['want', 'O que quer', 'Um objetivo visível'],
  ['flaw', 'Falha ou necessidade', 'O que precisa enfrentar em si'],
  ['obstacle', 'Obstáculo', 'O que impede'],
  ['stakes', 'O que perde se falhar', ''],
  ['turn', 'Virada', 'O que muda tudo no meio'],
  ['climax', 'Clímax', 'A escolha difícil'],
  ['ending', 'Final', 'Consequência da escolha'],
  ['finalImage', 'Imagem final', 'O último quadro do filme'],
  ['theme', 'Tema', ''],
  ['motif', 'Elemento que volta', 'Objeto ou gesto que muda de sentido'],
]

function StoryCard({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const story = p.story
  const save = (patch: Partial<Story>) => run('Salvando', 'PUT', '/fields', { story: patch })
  if (!story) return null
  const beats = (next: Story['beats']) => save({ beats: next })
  const seconds = story.beats.reduce((a, b) => a + b.seconds, 0)
  return (
    <section className="st-card">
      <div className="section-line">
        <h3>
          <BookOpen size={16} /> Estrutura da história
        </h3>
        <small>O roteiro e os planos seguem isto</small>
      </div>
      <div className="st-grid">
        {storyFields.map(([key, label, hint]) => (
          <Field key={key} label={label}>
            <TextField area rows={2} value={story[key] ?? ''} placeholder={hint} onSave={(v) => save({ [key]: v })} />
          </Field>
        ))}
      </div>
      <div className="st-field">
        <span>
          Batidas · {seconds}s de {p.idea.targetSeconds}s
        </span>
        <div className="beats">
          {story.beats.map((b, i) => (
            <div className="beat" key={i + b.what}>
              {i + 1}
              <TextField value={b.what} onSave={(what) => beats(story.beats.map((x, k) => (k === i ? { ...x, what } : x)))} />
              <input
                type="number"
                min={1}
                max={300}
                aria-label={'Segundos da batida ' + (i + 1)}
                defaultValue={b.seconds}
                onBlur={(e) => {
                  const n = Number(e.target.value)
                  if (n > 0 && n !== b.seconds) void beats(story.beats.map((x, k) => (k === i ? { ...x, seconds: n } : x)))
                }}
              />
              <button className="icon-btn" aria-label={'Remover batida ' + (i + 1)} disabled={!!busy} onClick={() => beats(story.beats.filter((_, k) => k !== i))}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
        {story.beats.length < 12 && (
          <button className="btn btn--sm btn--ghost" disabled={!!busy} onClick={() => beats([...story.beats, { what: 'Nova batida', seconds: 5 }])}>
            <Plus size={13} /> Adicionar batida
          </button>
        )}
      </div>
    </section>
  )
}

export function IdeaStage({ p, produce }: { p: Project; produce: () => void }) {
  const { busy, run, act } = useApi()
  const [ideas, setIdeas] = useState<{ title: string; logline: string; why: string }[]>([])
  const [seed, setSeed] = useState('')
  const [draft, setDraft] = useState(p.idea.text)
  const save = (idea: Partial<Project['idea']>) => run('Salvando', 'PUT', '/fields', { idea })
  const seconds = p.idea.targetSeconds
  return (
    <div className="st-stack">
      <section className="st-card brief">
        <h3>
          <PencilLine size={17} /> História do curta
        </h3>
        <Field label="Nome do projeto">
          <TextField value={p.title} onSave={(title) => run('Salvando', 'PUT', '/fields', { title })} />
        </Field>
        <Field label="O que acontece na história?">
          <DocumentField
            initial={p.idea.text}
            label="Ideia do curta"
            save={(text) => save({ text })}
            update={setDraft}
            busy={!!busy}
            placeholder="Ex.: numa cidade sem luz, um robô tenta manter acesa a última lâmpada."
          />
        </Field>
        <div className="brief-settings">
          <Field label="Formato">
            <select value={p.idea.aspect} onChange={(e) => save({ aspect: e.target.value })}>
              <option value="16:9">16:9 · Horizontal</option>
              <option value="9:16">9:16 · Vertical</option>
            </select>
          </Field>
          <Field label="Duração prevista">
            <select value={seconds} onChange={(e) => save({ targetSeconds: Number(e.target.value) })}>
              {[...new Set([10, 15, 30, 45, 60, 90, 120, 180, 300, 600, seconds])]
                .sort((a, b) => a - b)
                .map((t) => (
                  <option key={t} value={t}>
                    {t >= 60 ? (t / 60).toLocaleString('pt-BR') + ' min' : t + ' segundos'}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Tom ou gênero">
            <TextField value={p.idea.tone} placeholder="Ex.: suspense" onSave={(tone) => save({ tone })} />
          </Field>
          <Field label="Idioma das falas">
            <select value={p.idea.language || 'pt-BR'} onChange={(e) => save({ language: e.target.value })}>
              <option value="pt-BR">Português</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
              <option value="none">Sem falas</option>
            </select>
          </Field>
        </div>
        <label className="st-check">
          <input type="checkbox" checked={!!p.idea.voiceover} onChange={(e) => save({ voiceover: e.target.checked })} /> O filme tem um narrador em off
        </label>
      </section>
      {!p.production && !p.outputs.film && (
        <section className="st-card produce-offer">
          <div>
            <h3>
              <Wand2 size={16} /> Produzir curta completo
            </h3>
            <p>O Estúdio faz todas as etapas, da história ao filme com trilha, capa e trailer. Você aprova o valor uma vez e revê os planos antes dos vídeos.</p>
          </div>
          <button
            className="btn btn--primary"
            disabled={!!busy || !draft.trim()}
            onClick={async () => {
              if (await flushEdits(p.id)) produce()
            }}
          >
            Ver preço e produzir <ArrowRight size={15} />
          </button>
        </section>
      )}
      <section className="st-card director-kit">
        <div className="section-line">
          <h3>
            <Sparkles size={16} /> Etapa por etapa com o Diretor
          </h3>
          <small>Opcional · usa créditos</small>
        </div>
        <div className="st-actions">
          <input
            aria-label="Tema para sugestões"
            className="st-seed"
            placeholder="Tema para sugestões (opcional)"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
          <button
            className="btn"
            disabled={!!busy}
            onClick={() =>
              act('Diretor pensando', async () => {
                if (!(await flushEdits(p.id))) return
                const result = await call<{ ideas: typeof ideas; project: Project }>('POST', '/projects/' + p.id + '/director/ideas', { seed })
                setIdeas(result.ideas)
                if (useStudio.getState().projectId === p.id) await useStudio.getState().refresh()
              })
            }
          >
            <Spin on={busy === 'Diretor pensando'} />
            <Lightbulb size={15} />
            Sugerir 3 ideias
          </button>
          <button className="btn btn--soft" disabled={!!busy || !draft.trim()} onClick={() => run('Diretor escrevendo', 'POST', '/director/develop')}>
            <Spin on={busy === 'Diretor escrevendo'} />
            Desenvolver ideia
          </button>
        </div>
        {ideas.length > 0 && (
          <div className="st-ideas">
            {ideas.map((i) => (
              <div key={i.title} className="st-idea">
                <strong>{i.title}</strong>
                <p>{i.logline}</p>
                <small>{i.why}</small>
                <button
                  className="btn btn--sm"
                  disabled={!!busy}
                  onClick={async () => {
                    if (await run('Salvando', 'PUT', '/fields', { title: i.title, idea: { text: i.logline } })) setIdeas([])
                  }}
                >
                  Usar esta ideia
                </button>
              </div>
            ))}
          </div>
        )}
        {p.idea.logline ? (
          <div className="st-quote">
            <b>{p.idea.logline}</b>
            {p.idea.premise && <p>{p.idea.premise}</p>}
          </div>
        ) : (
          <p className="stage-note">Desenvolver cria o título, a sinopse e a estrutura da história: objetivo, obstáculo, virada e final. Você também pode ir direto para o roteiro.</p>
        )}
        {!!p.idea.suggestedSeconds && p.idea.suggestedSeconds !== seconds && (
          <Notice>
            <div className="st-banner">
              O Diretor sugere {p.idea.suggestedSeconds}s para esta história.
              <button className="btn btn--sm" onClick={() => save({ targetSeconds: p.idea.suggestedSeconds ?? seconds })}>
                Usar duração
              </button>
            </div>
          </Notice>
        )}
        {p.idea.warnings?.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
      </section>
      <StoryCard p={p} />
      <StageFooter
        stage={draft.trim() ? 'A aprovação não gasta créditos.' : 'Escreva a ideia para continuar.'}
        next="Roteiro"
        disabled={!draft.trim() || !!busy}
        onApprove={approve(run, 'idea', 'script')}
      />
    </div>
  )
}

const scoreLabels: [keyof ScriptScore['scores'], string][] = [
  ['hook', 'Abertura'],
  ['conflict', 'Conflito'],
  ['turn', 'Virada'],
  ['ending', 'Final'],
  ['dialogue', 'Diálogos'],
  ['feasibility', 'Filmável em IA'],
]

/** Notas do Diretor para o roteiro, com o que funciona e o que corrigir. */
function ScoreCard({ score, rewrite, busy }: { score: ScriptScore; rewrite: () => void; busy: boolean }) {
  return (
    <section className="st-card" aria-label="Notas do roteiro">
      <div className="st-banner">
        <h3>Nota do roteiro · {score.average.toLocaleString('pt-BR')}</h3>
        {score.outdated && <small>O texto mudou depois desta nota</small>}
        {score.mustFix.length > 0 && !score.outdated && (
          <button className="btn btn--sm btn--soft" disabled={busy} onClick={rewrite}>
            <RefreshCw size={13} /> Reescrever com essas notas
          </button>
        )}
      </div>
      {score.verdict && <p className="st-sub">{score.verdict}</p>}
      <div className="script-score">
        <dl>
          {scoreLabels.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <meter min={0} max={10} low={6} high={7.5} optimum={10} value={score.scores[key]} aria-label={label} />
              <dd>{score.scores[key].toLocaleString('pt-BR')}</dd>
            </div>
          ))}
        </dl>
        <div>
          {score.mustFix.length > 0 && (
            <>
              <h4>Corrigir</h4>
              <ul>
                {score.mustFix.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
          {score.strengths.length > 0 && (
            <>
              <h4>Funciona</h4>
              <ul>
                {score.strengths.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

export function ScriptStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const dialog = useStore((s) => s.dialog)
  const [fb, setFb] = useState('')
  const [text, setText] = useState(p.script)
  const [undo, setUndo] = useState<string>()
  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  async function generate(notes = '') {
    if (
      words &&
      !(await dialog({
        title: 'Reescrever o roteiro?',
        message: 'O Diretor usará créditos e substituirá o texto. Você pode recuperar a versão atual até sair desta etapa.',
        confirmLabel: 'Reescrever com IA',
      }))
    )
      return
    const feedback = notes || fb.trim() || (words ? 'Aprimore o roteiro mantendo a história.' : '')
    if (await run('Diretor escrevendo', 'POST', '/director/script', { feedback })) {
      setUndo(text)
      setFb('')
    }
  }
  return (
    <div className="st-stack">
      <div className="writing-tools">
        <button className="btn btn--soft" disabled={!!busy || !p.idea.text.trim()} onClick={() => generate()}>
          <Spin on={busy === 'Diretor escrevendo'} />
          <Sparkles size={15} />
          {words ? 'Reescrever com o Diretor' : 'Gerar roteiro com o Diretor'}
        </button>
        <button className="btn" disabled={!!busy || !words} onClick={() => run('Diretor revisando', 'POST', '/director/scriptReview')}>
          <Spin on={busy === 'Diretor revisando'} />
          Dar nota ao roteiro
        </button>
        <small>Consultas usam créditos</small>
      </div>
      {!p.idea.text.trim() && <Notice>Escreva uma ideia para usar o Diretor ou cole seu roteiro abaixo.</Notice>}
      {p.idea.text && (
        <details className="story-source">
          <summary>Premissa · {p.title}</summary>
          <p>{p.idea.logline || p.idea.text}</p>
        </details>
      )}
      <div className="paper-wrap">
        <div className="paper-head">
          <FileText size={15} />
          Texto do roteiro <span>{words} palavras</span>
          {undo !== undefined && (
            <button
              className="text-action"
              disabled={!!busy}
              onClick={async () => {
                if (await run('Salvando', 'PUT', '/fields', { script: undo })) setUndo(undefined)
              }}
            >
              Restaurar versão anterior
            </button>
          )}
          {words > 0 && (
            <a
              className="icon-btn"
              aria-label="Baixar roteiro em texto"
              title="Baixar roteiro em texto"
              download={p.title + '.txt'}
              href={'data:text/plain;charset=utf-8,' + encodeURIComponent(text)}
            >
              <Download size={15} />
            </a>
          )}
        </div>
        <DocumentField
          initial={p.script}
          save={(script) => run('Salvando', 'PUT', '/fields', { script })}
          update={setText}
          busy={!!busy}
          label="Texto do roteiro"
          script
          placeholder={'Escreva ou cole seu roteiro aqui.\n\nINT. ESTAÇÃO — NOITE\n\nO rádio acende sozinho. Uma voz corta o silêncio…'}
        />
      </div>
      <Field label="Notas para o Diretor" hint="O Diretor usa estas instruções ao gerar ou reescrever o roteiro.">
        <input value={fb} onChange={(e) => setFb(e.target.value)} placeholder="Ex.: menos diálogos e um final em aberto" />
      </Field>
      {p.scriptScore && (
        <ScoreCard
          score={p.scriptScore}
          busy={!!busy}
          rewrite={() => generate('Mantenha o que funciona e corrija:\n- ' + p.scriptScore!.mustFix.join('\n- '))}
        />
      )}
      {p.scriptReview && !p.scriptScore && (
        <div className="st-card">
          <h3>Revisão do Diretor</h3>
          <pre className="st-pre">{p.scriptReview}</pre>
          <button className="btn btn--sm" onClick={() => setFb(p.scriptReview ?? '')}>
            Usar como notas
          </button>
        </div>
      )}
      <StageFooter
        stage={words ? '' : 'Escreva ou gere um roteiro.'}
        next="Bíblia"
        disabled={!words || !!busy}
        onApprove={approve(run, 'script', 'bible')}
      />
    </div>
  )
}
const refTypes = {
  character: { label: 'Personagem', icon: UserRound, hint: 'Rosto, cabelo, idade, roupa e acessórios.' },
  location: { label: 'Cenário', icon: MapPin, hint: 'Planta, luz e posição de portas, móveis e janelas.' },
  prop: { label: 'Objeto', icon: Box, hint: 'Material, cor, dimensões e marcas distintivas.' },
}
function RefCard({ p, r }: { p: Project; r: Ref }) {
  const { busy, run, act } = useApi()
  const dialog = useStore((s) => s.dialog)
  const base = useRef<HTMLInputElement>(null)
  const put = (patch: Partial<Ref>) => run('Salvando', 'PUT', '/refs/' + r.code, patch)
  return (
    <div className="ref-sheet">
      <div className="st-ref__head">
        <span className="st-code">{r.code}</span>
        <select aria-label="Tipo de elemento" disabled={!!busy} value={r.kind} onChange={(e) => put({ kind: e.target.value as Ref['kind'] })}>
          {Object.entries(refTypes).map(([k, { label }]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <label className="ref-title">
          <span className="sr-only">Nome do elemento</span>
          <TextField value={r.name} onSave={(name) => put({ name })} />
        </label>
        <button
          className="icon-btn danger"
          disabled={!!busy}
          aria-label="Remover elemento"
          onClick={async () => {
            if (
              await dialog({
                title: 'Remover “' + r.name + '”?',
                message: 'A referência sai da Bíblia. Confira os planos que usam este elemento antes de produzir.',
                confirmLabel: 'Remover',
                danger: true,
              })
            )
              await run('Removendo', 'DELETE', '/refs/' + r.code)
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
      {r.imageOutdated && <Notice tone="warn">A imagem ainda usa a descrição anterior. Confira em Imagens.</Notice>}
      <Field label="Papel na história">
        <TextField area rows={2} value={r.description} onSave={(description) => put({ description })} />
      </Field>
      <Field label="Características fixas · inglês" hint={refTypes[r.kind].hint}>
        <TextField area rows={3} value={r.lock} onSave={(lock) => put({ lock })} />
      </Field>
      <Field label="Prompt da imagem · inglês">
        <TextField area rows={3} value={r.imagePrompt} onSave={(imagePrompt) => put({ imagePrompt })} />
      </Field>
      {r.kind === 'character' && <VoiceBox p={p} r={r} />}
      {r.kind === 'character' && (
        <div className="st-base">
          {r.baseImage ? <img src={fileUrl(p, r.baseImage, 1)} alt="Foto base" /> : <UserRound size={18} />}
          <span>{r.baseImage ? 'Foto usada na ficha e nos quadros iniciais' : 'Foto do rosto (opcional)'}</span>
          <button className="btn btn--sm" onClick={() => base.current?.click()} disabled={!!busy}>
            <Upload size={13} />
            {r.baseImage ? 'Trocar foto' : 'Enviar foto'}
          </button>
          <input
            hidden
            ref={base}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file)
                void act('Enviando', async () =>
                  run('Enviando', 'POST', '/refs/' + r.code + '/upload', { as: 'base', dataUrl: await readFileAsDataUrl(file) }),
                )
              e.target.value = ''
            }}
          />
        </div>
      )}
    </div>
  )
}

type LibraryItem = { project: string; title: string; code: string; name: string; image: string }
export function BibleStage({ p }: { p: Project }) {
  const { busy, run, act } = useApi()
  const dialog = useStore((s) => s.dialog)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Ref['kind']>('character')
  const [code, select] = useState('')
  const [adding, add] = useState(false)
  const [library, setLibrary] = useState<LibraryItem[]>()
  const current = p.refs.find((r) => r.code === code) ?? p.refs[0]
  const has = p.refs.length > 0
  async function create() {
    const key =
      name
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24) || 'NOVO'
    const result = await run('Adicionando', 'POST', '/refs', { code: key, name: name.trim(), kind })
    if (result) {
      select(key)
      setName('')
      add(false)
    }
  }
  async function generate() {
    if (
      has &&
      !(await dialog({
        title: 'Recriar a Bíblia?',
        message: 'O Diretor vai reescrever o estilo e as descrições. Confira as referências e os planos depois da mudança. A consulta usa créditos.',
        confirmLabel: 'Recriar com IA',
      }))
    )
      return
    if (await run('Criando a Bíblia', 'POST', '/director/bible')) select('')
  }
  return (
    <div className="st-stack">
      <StaleNotice p={p} which="bible" />
      <div className="writing-tools">
        <button className="btn btn--soft" disabled={!!busy || !p.script.trim()} onClick={generate}>
          <Spin on={busy === 'Criando a Bíblia'} />
          {has ? <RefreshCw size={15} /> : <Sparkles size={15} />}
          {has ? 'Recriar com o Diretor' : 'Criar Bíblia com o Diretor'}
        </button>
        <button className="btn" disabled={!!busy} onClick={() => add(!adding)} aria-expanded={adding}>
          <Plus size={15} />
          Novo elemento
        </button>
        <button
          className="btn"
          disabled={!!busy}
          onClick={() =>
            act('Abrindo biblioteca', async () => setLibrary((await call<LibraryItem[]>('GET', '/library')).filter((x) => x.project !== p.id)))
          }
        >
          <FolderOpen size={15} />
          Reutilizar
        </button>
      </div>
      {adding && (
        <form
          className="st-card"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <div className="st-actions">
            <select aria-label="Categoria" style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value as Ref['kind'])}>
              {Object.entries(refTypes).map(([k, { label }]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <input
              autoFocus
              className="st-seed"
              aria-label="Nome do novo elemento"
              placeholder="Nome"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn btn--primary" disabled={!!busy || !name.trim()}>
              Adicionar
            </button>
          </div>
        </form>
      )}
      {library && (
        <div className="st-card">
          <div className="section-line">
            <h3>Referências de outros projetos</h3>
            <button className="icon-btn" aria-label="Fechar biblioteca" onClick={() => setLibrary(undefined)}>
              <X size={15} />
            </button>
          </div>
          <div className="ref-library">
            {library.map((x) => (
              <button
                className="btn"
                key={x.project + x.code}
                disabled={!!busy || p.refs.some((r) => r.code === x.code)}
                onClick={async () => {
                  if (await run('Copiando', 'POST', '/reuse', { project: x.project, code: x.code })) {
                    select(x.code)
                    setLibrary(undefined)
                  }
                }}
              >
                <img width="48" height="32" alt="" src={'/local-api/studio/projects/' + x.project + '/file?p=' + encodeURIComponent(x.image)} />
                {x.name} · {x.title}
              </button>
            ))}
            {!library.length && <span className="stage-note">Imagens de outros curtas aparecerão aqui para uso gratuito.</span>}
          </div>
        </div>
      )}
      {!p.script.trim() && (
        <Notice>
          <div className="st-banner">
            O Diretor precisa do roteiro. Você também pode adicionar elementos à mão.
            <button className="btn btn--sm" onClick={() => useStudio.getState().setStage('script')}>
              Roteiro <ArrowRight size={14} />
            </button>
          </div>
        </Notice>
      )}
      <div className="st-card">
        <h3>
          <BookOpen size={17} />
          Direção de arte
        </h3>
        <div className="st-grid">
          <Field label="Visual do filme · inglês">
            <TextField
              area
              rows={2}
              value={p.style.look}
              placeholder="35mm, muted colors, warm side light…"
              onSave={(look) => run('Salvando', 'PUT', '/fields', { style: { look } })}
            />
          </Field>
          <Field label="Evitar · inglês">
            <TextField
              area
              rows={2}
              value={p.style.negative}
              placeholder="Text, watermarks, distorted faces…"
              onSave={(negative) => run('Salvando', 'PUT', '/fields', { style: { negative } })}
            />
          </Field>
        </div>
      </div>
      {current ? (
        <section className="ref-browser">
          <div className="ref-index">
            {p.refs.map((r) => {
              const Icon = refTypes[r.kind].icon
              const pic = r.image || r.baseImage
              return (
                <button key={r.code} aria-pressed={r === current} onClick={() => select(r.code)}>
                  {pic ? <img alt="" src={fileUrl(p, pic, 1)} /> : <Icon size={18} />}
                  <span>
                    <b>{r.name}</b>
                    <small>{refTypes[r.kind].label}</small>
                  </span>
                </button>
              )
            })}
          </div>
          <RefCard key={current.code} p={p} r={current} />
        </section>
      ) : (
        <div className="work-empty">
          <BookOpen size={30} />
          <h3>Personagens, cenários e objetos</h3>
          <p>
            Crie a Bíblia a partir do roteiro com uma consulta paga ao Diretor ou adicione os elementos manualmente. As imagens são geradas em outra
            etapa.
          </p>
        </div>
      )}
      <StageFooter
        stage={has ? p.refs.length + ' elementos' : 'Adicione pelo menos um elemento.'}
        next="Planos"
        disabled={!has || !!busy}
        onApprove={approve(run, 'bible', 'shots')}
      />
    </div>
  )
}
