import { useState } from 'react'
import { ImagePlus, Sparkles } from 'lucide-react'
import { fileUrl, readFileAsDataUrl, useStudio, type Project, type Shot } from './api'
import { Field, TextField, usd, useApi } from './ui'
import { useStore } from '../lib/store'
import './board.css'

export function Costs({ p }: { p: Project }) {
  const { run } = useApi()
  const e = p.estimate
  const known = !e.priceUnknown && !e.uncertain
  const exact = (n: number) => 'US$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
  return (
    <details className="costs">
      <summary>
        <span>
          Já registrado <b>{exact(p.spent)}</b>
        </span>
        <span>
          Falta produzir <b>{known ? '≈ ' + usd(e.total) : 'A confirmar'}</b>
        </span>
        <span>
          Total previsto <b>{known ? '≈ ' + usd(p.spent + e.total) : 'A confirmar'}</b>
        </span>
        {!!p.budget.approvedAt && (
          <span>
            Saldo do orçamento <b>{exact(p.remaining)}</b>
          </span>
        )}
        <strong>Detalhes</strong>
      </summary>
      <div className="cost-body">
        <p>
          Registrado no projeto, incluindo reservas · Diretor {exact(e.byKind.llm ?? 0)} · Imagens {exact(e.byKind.image ?? 0)} · Vídeos{' '}
          {exact(e.byKind.video ?? 0)}
        </p>
        <p>
          Faltam {e.missingRefs} referências e {e.missingStarts} quadros iniciais (≈ {usd(e.images)}). Vídeos pendentes{' '}
          {known ? '≈ ' + usd(e.videos) : 'com custo a confirmar'}.
        </p>
        {!!e.uncovered && (
          <p>
            Inclui uma projeção de {e.uncovered}s ainda sem planos {known ? '(≈ ' + usd(e.forecast) + ')' : ''}.
          </p>
        )}
        <p>
          O cálculo considera os itens conhecidos e a duração prevista. Novas consultas ao Diretor, imagens ainda não planejadas, novas tentativas e extras de
          publicação podem aumentar o total.
        </p>
        {e.uncertain && <p className="bad">Envio incerto. Confira a atividade da OpenRouter antes de refazer.</p>}
        {p.spendLog.length > 0 && (
          <details>
            <summary>Histórico de gastos ({p.spendLog.length})</summary>
            {p.spendLog
              .slice()
              .reverse()
              .map((x, i) => (
                <p key={i}>
                  {new Date(x.at).toLocaleString('pt-BR')} · {x.what} · {exact(x.usd)}
                </p>
              ))}
          </details>
        )}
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
      </div>
    </details>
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
  const i = Math.min(selected, p.shots.length - 1)
  const s = p.shots[i]
  const total = p.shots.reduce((a, x) => a + x.duration, 0)
  const start = p.shots.slice(0, i).reduce((a, x) => a + x.duration, 0)
  if (!s) return null
  const frame = image(p, s, i)
  return (
    <section className="board">
      <div className="board-screen">
        <div className="board-player">
          {s.clip ? (
            <video key={s.clip} controls src={fileUrl(p, s.clip, s.clipAt ?? 1)} />
          ) : frame ? (
            <img key={s.id} src={fileUrl(p, frame, 1)} alt={s.title} />
          ) : (
            <p>{s.summary || s.title}</p>
          )}
        </div>
        <div className="board-controls">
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
      <Field label="Modelo de vídeo">
        <select disabled={!!busy} value={s.videoModel || ''} onChange={(e) => run('Ajustando', 'POST', path + '/production', { model: e.target.value })}>
          <option value="">IA do projeto</option>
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
