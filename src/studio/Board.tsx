import { useEffect, useState } from 'react'
import { Play, Pause, ImagePlus, Sparkles } from 'lucide-react'
import { fileUrl, readFileAsDataUrl, useStudio, type Project, type Shot } from './api'
import { Field, TextField, usd, useApi } from './ui'
import { useStore } from '../lib/store'
import './board.css'

export function Economy({ p }: { p: Project }) {
  const { run, busy } = useApi()
  const dialog = useStore((s) => s.dialog)
  const setStage = useStudio((s) => s.setStage)
  const canPlan = !!(p.script.trim() || p.idea.text.trim()) && !p.shots.some((s) => s.clip || s.jobId || s.uncertain)
  async function local() {
    if (
      (p.shots.length || p.pendingPlan) &&
      !(await dialog({
        title: 'Substituir o planejamento?',
        message: 'O rascunho substituirá os planos e quadros atuais, inclusive o lote salvo.',
        confirmLabel: 'Substituir',
      }))
    )
      return
    await run('Criando rascunho', 'POST', '/director/local')
    if (useStudio.getState().projectId === p.id) setStage('shots')
  }
  return (
    <section className="eco st-card">
      <div>
        <h3>Produção econômica</h3>
        <p className="st-sub">
          Use sua ideia ou roteiro para criar um storyboard sem IA. Envie fotos para produzir planos locais sem créditos ou escolha IA para cenas de ação.
        </p>
      </div>
      <button className="btn btn--soft" disabled={!!busy || !canPlan} onClick={local}>
        Rascunho local · grátis
      </button>
      {!p.budget.approvedAt && (
        <Field label="Teto do Diretor (US$)" hint="Antes de aprovar a produção. Zero bloqueia IA.">
          <input
            type="number"
            min={0}
            max={10}
            step={0.05}
            key={p.planningLimit}
            defaultValue={p.planningLimit ?? 0.5}
            onBlur={(e) => {
              if (e.target.value && Number(e.target.value) !== (p.planningLimit ?? 0.5))
                void run('Salvando', 'PUT', '/fields', { planningLimit: Number(e.target.value) })
            }}
          />
        </Field>
      )}
      <Field label="Memória de continuidade" hint="Usada ao planejar e conversar.">
        <TextField
          area
          rows={2}
          value={p.memory ?? ''}
          placeholder="Ex. Casaco vermelho até a cena 3, depois molhado."
          onSave={(memory) => run('Salvando', 'PUT', '/fields', { memory })}
        />
      </Field>
    </section>
  )
}

function image(p: Project, s: Shot, i: number) {
  return (
    s.startFrame ||
    (s.frameMode === 'prev_last' && p.shots[i - 1]?.lastFrame) ||
    s.lastFrame ||
    p.refs.find((r) => s.refs.includes(r.code) && r.image)?.image ||
    undefined
  )
}

export function Board({ p }: { p: Project }) {
  const [selected, select] = useState(0)
  const [play, playing] = useState(false)
  const i = Math.min(selected, p.shots.length - 1)
  const s = p.shots[i]
  const total = p.shots.reduce((a, x) => a + x.duration, 0)
  const start = p.shots.slice(0, i).reduce((a, x) => a + x.duration, 0)
  const duration = s?.duration
  useEffect(() => {
    if (!play || !duration) return
    const timer = setTimeout(() => {
      if (i + 1 === p.shots.length) playing(false)
      else select(i + 1)
    }, duration * 1000)
    return () => clearTimeout(timer)
  }, [play, i, duration, s?.id, p.shots.length])
  if (!s) return null
  const frame = image(p, s, i)
  return (
    <section className="board">
      <div className="board-screen">
        <div className="board-player">
          {s.clip ? (
            <video key={s.clip + String(play)} controls={!play} autoPlay={play} muted={play} src={fileUrl(p, s.clip, s.clipAt ?? 1)} />
          ) : frame ? (
            <img key={s.id} className={play ? 'anim' : ''} style={{ animationDuration: s.duration + 's' }} src={fileUrl(p, frame, 1)} alt={s.title} />
          ) : (
            <p>{s.summary || s.title}</p>
          )}
          {play && s.dialogue && <strong>{s.dialogue}</strong>}
        </div>
        <div className="board-controls">
          <button
            className="btn btn--soft"
            onClick={() => {
              if (!play && i === p.shots.length - 1) select(0)
              playing(!play)
            }}
          >
            {play ? <Pause size={14} /> : <Play size={14} />}
            {play ? 'Pausar' : 'Animatic'}
          </button>
          <span>
            {start}s / {total}s · {i + 1} de {p.shots.length}
          </span>
        </div>
        <div className="board-strip">
          {p.shots.map((x, j) => {
            const img = image(p, x, j)
            return (
              <button
                key={x.id}
                aria-pressed={i === j}
                onClick={() => {
                  playing(false)
                  select(j)
                }}
                title={x.title}
              >
                {img && <img src={fileUrl(p, img, 1)} alt="" />}
                <span>
                  {j + 1} · {x.duration}s
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <Inspector key={s.id} p={p} s={s} />
    </section>
  )
}

function Inspector({ p, s }: { p: Project; s: Shot }) {
  const [msg, setMsg] = useState('')
  const { run, busy, act } = useApi()
  const dialog = useStore((st) => st.dialog)
  const q = p.quotes[s.id]
  const path = '/shots/' + s.id
  const last = s.thread?.at(-1)
  const models = useStudio((st) => st.videoModels)
  async function ask(inspect: boolean) {
    if (
      !(await dialog({
        title: inspect ? 'Avaliar três quadros?' : 'Consultar o Diretor?',
        message:
          (inspect
            ? 'Envia três quadros reduzidos, o contexto e o prompt à OpenRouter. A análise não inclui áudio. '
            : 'Envia a pergunta, a memória e o plano à OpenRouter. ') + 'Uma chamada paga, sem regenerar o vídeo.',
        confirmLabel: 'Consultar IA',
      }))
    )
      return
    await run('Consultando o Diretor', 'POST', inspect ? '/director/inspect' : '/director/consult', { shotId: s.id, feedback: msg })
  }
  return (
    <aside className="board-inspector">
      <small>
        PLANO · {s.duration}s · {q.price == null ? 'Sem preço' : usd(q.price)}
      </small>
      <h3>{s.title}</h3>
      <p>{s.summary}</p>
      <label className="btn">
        <ImagePlus size={15} />
        Enviar quadro
        <input
          hidden
          disabled={!!busy}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void act('Enviando', async () => run('Enviando', 'POST', path + '/upload-start', { dataUrl: await readFileAsDataUrl(f), activate: true }))
            e.target.value = ''
          }}
        />
      </label>
      <Field label="Produção · mais baratos primeiro">
        <select
          disabled={!!busy}
          value={s.localStill ? 'local' : s.videoModel || ''}
          onChange={(e) => run('Ajustando', 'POST', path + '/production', { model: e.target.value })}
        >
          <option value="">IA do projeto</option>
          <option value="local" disabled={!s.startFrame}>
            Local · zoom sem voz · grátis
          </option>
          {q.options.map((o) => (
            <option key={o.id} value={o.id}>
              {usd(o.cost)} · {models.find((m) => m.id === o.id)?.name ?? o.id} · {o.resolution}
            </option>
          ))}
        </select>
      </Field>
      {s.takes?.some((t) => t.clip !== s.clip) && (
        <details>
          <summary>Comparar e restaurar takes</summary>
          {s.takes
            .filter((t) => t.clip !== s.clip)
            .map((t) => (
              <div key={t.clip}>
                <video controls preload="metadata" src={fileUrl(p, t.clip, 1)} />
                <button className="btn" disabled={!!busy} onClick={() => run('Restaurando', 'POST', path + '/restore', { clip: t.clip })}>
                  Restaurar · {t.model}
                </button>
              </div>
            ))}
        </details>
      )}
      <details open={!!last}>
        <summary>Diretor IA · opcional</summary>
        {s.thread?.map((t, j) => (
          <div key={j}>
            <b>{t.question}</b>
            <p>{t.reply}</p>
          </div>
        ))}
        {last?.prompt && (
          <details>
            <summary>Ver prompt sugerido</summary>
            <p>{last.prompt}</p>
            <button className="btn" disabled={!!busy} onClick={() => run('Aplicando', 'PUT', path, { prompt: last.prompt })}>
              Aplicar sem gerar
            </button>
          </details>
        )}
        <textarea rows={2} maxLength={1200} value={msg} placeholder="Como corrigir a luz?" onChange={(e) => setMsg(e.target.value)} />
        <div className="st-actions">
          <button className="btn" disabled={!!busy || !msg.trim()} onClick={() => ask(false)}>
            <Sparkles size={14} />
            Perguntar
          </button>
          {s.clip && (
            <button className="btn" disabled={!!busy} onClick={() => ask(true)}>
              Analisar quadros
            </button>
          )}
        </div>
      </details>
    </aside>
  )
}
