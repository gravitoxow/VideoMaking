// Produção completa: aprovar o valor uma vez e acompanhar o curta da ideia ao filme.
import { Check, CircleSlash2, Download, Eye, Film, Pause, Play, RotateCcw, Wand2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { getBalance, type Balance } from '../lib/localApi'
import { call, rateOf, STAGES, STEP_STAGE, useStudio, type Project } from './api'
import { Field, flushEdits, Notice, Spin, usd, useApi } from './ui'
import './produce.css'

type Pauses = 'plans' | 'first' | 'none'

/** Formulário único: valor, resolução, pausas e o que incluir. O botão mostra o limite que está sendo aprovado. */
export function ProduceCard({ p, onDone }: { p: Project; onDone: () => void }) {
  const { busy, run } = useApi()
  const settings = useStudio((s) => s.settings)
  const model = useStudio((s) => s.videoModels).find((m) => m.id === settings?.videoModel)
  const [res, setRes] = useState(p.budget.resolution)
  const [typed, setLimit] = useState(p.budget.approvedAt ? String(p.budget.limit) : '')
  const [pauses, setPauses] = useState<Pauses>('first')
  const [music, setMusic] = useState(p.production?.music ?? true)
  const [supervisor, setSupervisor] = useState(p.budget.supervisor !== false)
  const [autoRedo, setAutoRedo] = useState(!!p.budget.autoRedo)
  const [quote, setQuote] = useState<{ res: string; estimate?: Project['estimate'] }>()
  const [balance, setBalance] = useState<Balance | null>(null)
  useEffect(() => {
    let live = true
    void getBalance().then((b) => live && setBalance(b))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    let live = true
    call<Project['estimate']>('GET', '/projects/' + p.id + '/budget?resolution=' + res).then(
      (estimate) => live && setQuote({ res, estimate }),
      () => live && setQuote({ res }),
    )
    return () => {
      live = false
    }
  }, [p.id, p.updatedAt, res])
  const estimate = quote?.res === res ? quote.estimate : undefined
  const full = estimate?.full
  const noMusic = music || p.outputs.music ? 0 : (settings?.musicCostUsd ?? 0)
  const total = full ? Math.max(0, full.total - noMusic) : 0
  const suggested = full ? Math.ceil((p.spent + total * 1.2) * 2) / 2 : 0
  const limit = typed || String(Math.max(1, suggested))
  const lim = Number(limit)
  const valid = Number.isFinite(lim) && lim >= 0.01 && lim <= 200
  const short = balance?.usd != null && !!full && balance.usd < total
  const formats = ['480p', '720p', '1080p'].filter((r) => !model?.resolutions.length || model.resolutions.includes(r) || r === res)
  const rows: [string, number | undefined][] = [
    ['Vídeos', full?.videos],
    ['Imagens', full?.images],
    ['Diretor e supervisor', full?.text],
    ['Vozes e trilha', full && Math.max(0, full.sound - noMusic)],
  ]
  async function go() {
    if (!(await flushEdits(p.id))) return
    const approved = await run('Salvando', 'POST', '/budget', {
      limit: lim,
      resolution: res,
      audio: p.budget.audio,
      reviewFirst: pauses === 'first',
      reviewEach: false,
      supervisor,
      autoRedo: supervisor && autoRedo,
    })
    if (approved && (await run('Iniciando', 'POST', '/produce', { stopAtPlans: pauses !== 'none', music }))) onDone()
  }
  return (
    <div className="st-stack produce-card">
      <p className="stage-note">
        O Estúdio escreve a história, dá nota ao roteiro, cria personagens e vozes, planeja os planos, gera imagens e vídeos, confere cada clipe, compõe
        a trilha e entrega o filme com capa e trailer. Você pode pausar, editar e continuar em qualquer ponto.
      </p>
      <dl className="produce-costs" aria-live="polite">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value == null ? '…' : estimate?.priceUnknown && label === 'Vídeos' ? 'A confirmar' : '≈ ' + usd(Math.round(value * 100) / 100)}</dd>
          </div>
        ))}
        <div className="sum">
          <dt>Previsto para {p.idea.targetSeconds}s</dt>
          <dd>{full ? '≈ ' + usd(Math.round(total * 100) / 100) : '…'}</dd>
        </div>
      </dl>
      <div className="st-grid">
        <Field label="Limite do projeto em US$" hint={'Nada passa deste valor' + (p.spent ? '. Inclui ' + usd(p.spent) + ' já gastos' : '') + '.'}>
          <input type="number" min={0.01} max={200} step={0.5} value={limit} aria-invalid={!valid} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        <Field label="Resolução dos vídeos" hint={model?.name}>
          <select value={res} onChange={(e) => setRes(e.target.value)}>
            {formats.map((r) => (
              <option key={r} value={r}>
                {r}
                {rateOf(model, r) != null ? ' · ' + usd(rateOf(model, r)) + '/s' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Quando parar para você ver">
          <select value={pauses} onChange={(e) => setPauses(e.target.value as Pauses)}>
            <option value="first">Nos planos e no 1º vídeo · recomendado</option>
            <option value="plans">Só nos planos, antes de gastar com vídeo</option>
            <option value="none">Só se houver um problema</option>
          </select>
        </Field>
      </div>
      <div className="produce-options">
        <label className="st-check">
          <input type="checkbox" checked={music} onChange={(e) => setMusic(e.target.checked)} /> Compor trilha original
        </label>
        <label className="st-check">
          <input type="checkbox" checked={supervisor} onChange={(e) => setSupervisor(e.target.checked)} /> Supervisor confere cada vídeo
        </label>
        <label className="st-check">
          <input type="checkbox" disabled={!supervisor} checked={supervisor && autoRedo} onChange={(e) => setAutoRedo(e.target.checked)} /> Refazer uma vez,
          sozinho, o vídeo reprovado (paga de novo)
        </label>
      </div>
      {!valid && <Notice tone="bad">Escolha um limite entre US$ 0,01 e US$ 200,00.</Notice>}
      {valid && !!full && p.spent + total > lim && (
        <Notice tone="warn">A previsão passa do limite. O Estúdio para antes de ultrapassar e guarda tudo que já foi feito.</Notice>
      )}
      {short && <Notice tone="warn">Seu saldo na OpenRouter é {usd(Math.round(balance.usd! * 100) / 100)}. Coloque créditos para chegar até o fim.</Notice>}
      <div className="st-actions">
        <button className="btn btn--primary" disabled={!!busy || !valid || !full || estimate?.priceUnknown} onClick={go}>
          <Spin on={!!busy} />
          <Wand2 size={15} /> Aprovar até {valid ? usd(lim) : '…'} e produzir
        </button>
        <small>Os limites por dia e por vídeo dos Ajustes continuam valendo.</small>
      </div>
    </div>
  )
}

/** Faixa no topo do projeto: em que passo está, o que falta e o que fazer agora. */
export function ProductionPanel({ p, open }: { p: Project; open: () => void }) {
  const { busy, run } = useApi()
  const dialog = useStore((s) => s.dialog)
  const { stage, setStage } = useStudio()
  if (!p.production) return null
  const finished = !!p.production.finishedAt && !p.active
  const mine = p.run.task === 'full'
  const failed = mine && p.run.state === 'error'
  const review = mine && p.run.state === 'review'
  const now = p.steps.find((s) => s.state === 'now')
  const look = p.production.waiting ? 'shots' : now && STEP_STAGE[now.key]
  const missed = p.steps.filter((s) => s.state === 'skipped')
  const done = p.steps.filter((s) => s.state === 'done').length
  const head = p.active ? 'Produzindo o curta' : finished ? 'Curta pronto' : failed ? 'A produção parou' : review ? 'Sua vez' : 'Produção pausada'
  async function leave() {
    if (
      finished ||
      (await dialog({
        title: 'Sair da produção completa?',
        message: 'Tudo que já foi feito continua no projeto. Você passa a comandar cada etapa à mão e pode voltar a produzir quando quiser.',
        confirmLabel: 'Sair da produção',
      }))
    )
      await run('Salvando', 'POST', '/produce/cancel')
  }
  return (
    <section className={'production ' + (failed ? 'bad' : review ? 'warn' : finished ? 'ok' : '')} aria-label="Produção completa">
      <div className="production-head">
        <div role="status">
          <strong>
            {p.active && <Spin on />}
            {head}
          </strong>
          {mine && p.run.detail && p.run.detail.replace(/\.$/, '') !== head && <p>{p.run.detail}</p>}
        </div>
        <div className="st-actions">
          {p.active ? (
            <button className="btn btn--sm" onClick={() => run('Pausando', 'POST', '/pause')}>
              <Pause size={14} /> Pausar depois deste item
            </button>
          ) : finished ? (
            <>
              {stage !== 'publish' && (
                <button className="btn btn--sm" onClick={() => setStage('publish')}>
                  <Download size={14} /> Arquivos
                </button>
              )}
              {stage !== 'edit' && (
                <button className="btn btn--sm btn--primary" onClick={() => setStage('edit')}>
                  <Film size={14} /> Assistir ao filme
                </button>
              )}
            </>
          ) : (
            <>
              {review && look && look !== stage && (
                <button className="btn btn--sm" onClick={() => setStage(look)}>
                  <Eye size={14} /> Ver {STAGES.find((x) => x.id === look)?.label.toLowerCase()}
                </button>
              )}
              <button className="btn btn--sm" disabled={!!busy} onClick={open}>
                Limite e opções
              </button>
              <button className="btn btn--sm btn--primary" disabled={!!busy || !p.budget.approvedAt} onClick={() => run('Iniciando', 'POST', '/produce')}>
                <Play size={14} /> Continuar
              </button>
            </>
          )}
          {!p.active && missed.length > 0 && (
            <button className="btn btn--sm" disabled={!!busy} onClick={() => run('Iniciando', 'POST', '/produce', { retrySkipped: true })}>
              <RotateCcw size={14} /> Tentar o que faltou
            </button>
          )}
          {!p.active && (
            <button className="icon-btn" aria-label={finished ? 'Fechar aviso' : 'Sair da produção completa'} title={finished ? 'Fechar' : 'Sair da produção completa'} disabled={!!busy} onClick={leave}>
              <X size={15} />
            </button>
          )}
        </div>
      </div>
      {!finished && (
        <ol className="production-steps" aria-label={done + ' de ' + p.steps.length + ' passos prontos'}>
          {p.steps.map((s) => (
            <li key={s.key} className={s.state}>
              <button title={s.note || 'Abrir ' + s.label} aria-current={s.state === 'now' ? 'step' : undefined} onClick={() => setStage(STEP_STAGE[s.key])}>
                {s.state === 'done' ? <Check size={12} /> : s.state === 'skipped' ? <CircleSlash2 size={12} /> : s.state === 'now' && p.active ? <Spin on /> : <i />}
                {s.label}
              </button>
            </li>
          ))}
        </ol>
      )}
      {missed.map((s) => (
        <p key={s.key} className="production-note">
          {s.label} ficou de fora: {s.note}
        </p>
      ))}
    </section>
  )
}
