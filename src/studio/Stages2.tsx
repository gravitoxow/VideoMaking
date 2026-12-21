import { Pause } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { call, rateOf, useStudio, type Project } from './api'
import { Field, Notice, Spin, usd, useApi } from './ui'

export function BudgetCard({ p, onDone }: { p: Project; onDone: () => void }) {
  const { busy, run } = useApi()
  const [limit, setLimit] = useState(String(p.budget.limit || Math.min(200, p.estimate.suggested)))
  const [res, setRes] = useState(p.budget.resolution)
  const [audio, setAudio] = useState(p.budget.audio)
  const [supervisor, setSupervisor] = useState(p.budget.supervisor !== false)
  const [autoRedo, setAutoRedo] = useState(!!p.budget.autoRedo)
  const [review, setReview] = useState(p.budget.reviewEach ? 'each' : p.budget.reviewFirst ? 'first' : 'all')
  const dialog = useStore((s) => s.dialog)
  const approved = !!p.budget.approvedAt
  const lim = Number(limit)
  const vmodels = useStudio((s) => s.videoModels)
  const settings = useStudio((s) => s.settings)
  const model = vmodels.find((m) => m.id === settings?.videoModel)
  const formats = ['480p', '720p', '1080p']
  const resOptions = formats.filter((r) => !model?.resolutions.length || model.resolutions.includes(r) || p.budget.resolution === r)
  const [quote, setQuote] = useState<{ res: string; updated: number; estimate?: Project['estimate'] }>()
  useEffect(() => {
    if (res === p.budget.resolution) return
    let active = true
    call<Project['estimate']>('GET', '/projects/' + p.id + '/budget?resolution=' + encodeURIComponent(res)).then(
      (estimate) => {
        if (active) setQuote({ res, updated: p.updatedAt, estimate })
      },
      () => {
        if (active) setQuote({ res, updated: p.updatedAt })
      },
    )
    return () => {
      active = false
    }
  }, [p.id, p.budget.resolution, p.updatedAt, res])
  const matches = quote?.res === res && quote.updated === p.updatedAt
  const estimate = res === p.budget.resolution ? p.estimate : matches ? quote.estimate : undefined
  const known = estimate && !estimate.priceUnknown && !estimate.uncertain
  const need = p.spent + (estimate?.total ?? 0)
  const valid = lim <= 200 && Number.isFinite(lim) && lim >= 0.01
  async function approveBudget() {
    const ok = await dialog({
      title: 'Aprovar limite de ' + usd(lim) + '?',
      message:
        'Esse limite inclui os ' +
        usd(p.spent) +
        ' já registrados. Ao iniciar uma geração, o Estúdio poderá usar mais ' +
        usd(Math.max(0, lim - p.spent)) +
        ' neste projeto. Os limites diários e por vídeo continuam valendo. Você pode pausar a fila.',
      confirmLabel: 'Aprovar ' + usd(lim),
    })
    if (
      ok &&
      (await run('Salvando', 'POST', '/budget', {
        limit: lim,
        resolution: res,
        audio,
        reviewFirst: review === 'first',
        reviewEach: review === 'each',
        supervisor,
        autoRedo: supervisor && autoRedo,
      }))
    )
      onDone()
  }
  return (
    <div className="st-card st-budget">
      <div className="cost-grid" aria-live="polite">
        <span>
          Registrado<b>{usd(p.spent)}</b>
        </span>
        <span>
          Falta produzir<b>{known ? '≈ ' + usd(estimate.total) : 'A confirmar'}</b>
        </span>
        <span>
          Previsão total<b>{known ? '≈ ' + usd(need) : 'A confirmar'}</b>
        </span>
      </div>
      <p className="st-sub">
        {estimate
          ? 'Imagens pendentes ≈ ' +
            usd(estimate.images) +
            '  ·  Vídeos em ' +
            res +
            ' ' +
            (known ? '≈ ' + usd(estimate.videos + estimate.forecast) : 'com custo a confirmar')
          : matches
            ? 'Não foi possível estimar essa resolução.'
            : 'Recalculando…'}
        <br />
        Consultas futuras ao Diretor, novas tentativas e extras de publicação podem aumentar o total.
      </p>
      <div className="st-grid">
        <Field
          label="Limite total em US$"
          hint={approved ? 'Limite atual de ' + usd(p.budget.limit) + ' · saldo de ' + usd(p.remaining) : 'Inclui tudo que já foi registrado.'}
        >
          <input type="number" min={0.01} max={200} step={0.01} value={limit} aria-invalid={!valid} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        <Field label="Resolução dos vídeos" hint={model?.name ?? 'Modelo do projeto'}>
          <select value={res} onChange={(e) => setRes(e.target.value)}>
            {resOptions.map((r) => (
              <option key={r} value={r}>
                {r}
                {rateOf(model, r) != null ? ' · ' + usd(rateOf(model, r)) + '/s' : ''}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {known && estimate.suggested <= 200 && (
        <button className="text-action" onClick={() => setLimit(String(estimate.suggested))}>
          Usar sugestão de {usd(estimate.suggested)} · inclui margem de 15% nos itens pendentes
        </button>
      )}
      {!valid ? (
        <Notice tone="bad">Escolha um limite entre US$ 0,01 e US$ 200,00.</Notice>
      ) : known && need > lim + 1e-9 ? (
        <Notice tone="warn">O total previsto excede o limite em {usd(need - lim)}. A fila vai parar antes de ultrapassar o limite.</Notice>
      ) : null}
      {estimate?.uncertain && <Notice tone="warn">Confira o envio pendente na OpenRouter antes de refazer o vídeo.</Notice>}
      {estimate?.priceUnknown && <Notice tone="warn">Escolha um modelo com preço disponível para liberar a geração de vídeo.</Notice>}
      <Field label="Pausar para revisão">
        <select value={review} onChange={(e) => setReview(e.target.value)}>
          <option value="first">Após o primeiro vídeo · recomendado</option>
          <option value="each">Após cada vídeo</option>
          <option value="all">Só se houver um problema</option>
        </select>
      </Field>
      <label className="st-check">
        <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} />
        Gerar som e falas junto com o vídeo (mesmo preço)
      </label>
      <label className="st-check">
        <input type="checkbox" checked={supervisor} onChange={(e) => setSupervisor(e.target.checked)} />
        Supervisor confere cada vídeo e para se achar um erro (centavos por vídeo)
      </label>
      <label className="st-check">
        <input type="checkbox" disabled={!supervisor} checked={supervisor && autoRedo} onChange={(e) => setAutoRedo(e.target.checked)} />
        Refazer uma vez, sozinho, o vídeo reprovado (paga de novo)
      </label>
      <div className="st-actions">
        <button className="btn btn--primary" disabled={!!busy || !valid || !estimate} onClick={approveBudget}>
          {approved ? 'Atualizar orçamento' : 'Aprovar orçamento'}
        </button>
        <small>A aprovação não inicia a geração.</small>
      </div>
    </div>
  )
}

export function RunBanner({ p, task }: { p: Project; task: 'images' | 'videos' }) {
  const { run } = useApi()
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
      </div>
    </Notice>
  )
}
