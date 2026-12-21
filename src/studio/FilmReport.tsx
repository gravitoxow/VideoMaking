import { useEffect, useState } from 'react'
import { call, type Project } from './api'
import { usd } from './ui'

const stages: Record<string, string> = {
  ideas: 'Ideias',
  develop: 'Premissa',
  script: 'Roteiro',
  scriptReview: 'Revisão de roteiro',
  bible: 'Bíblia',
  shots: 'Planos',
  shotsReview: 'Continuidade',
  inspect: 'Análise visual',
  consult: 'Conversa por plano',
  sequence: 'Conversa geral',
  resolve: 'Correções',
  element: 'Elementos',
  frame: 'Quadros iniciais',
  video: 'Vídeos',
  thumb: 'Capa',
  editPlan: 'Edição',
  publish: 'Publicação',
  image: 'Imagens',
  voice: 'Vozes dos personagens',
  narration: 'Narração',
  music: 'Trilha',
  audio: 'Som',
  supervise: 'Supervisor',
  llm: 'Diretor',
}
export function FilmReport({ p }: { p: Project }) {
  const [quote, setQuote] = useState<{ date: string; rate: number } | null>()
  const [manual, setManual] = useState('')
  useEffect(() => {
    let alive = true
    call<{ date: string; rate: number }>('GET', '/exchange').then(
      (r) => {
        if (alive) setQuote(r)
      },
      () => {
        if (alive) setQuote(null)
      },
    )
    return () => {
      alive = false
    }
  }, [])
  const rate = manual ? Number(manual.replace(',', '.')) : quote?.rate
  const converted =
    rate && Number.isFinite(rate) && rate > 0 ? (p.spent * rate).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null
  const rows = new Map<string, { model: string; stage: string; cost: number; count: number }>()
  let uncertain = false
  for (const entry of p.spendLog) {
    const model = entry.model || 'Modelo não registrado'
    const stage = stages[entry.stage ?? ''] ?? stages[entry.kind] ?? entry.kind
    const key = stage + '|' + model
    const row = rows.get(key) ?? { model, stage, count: 0, cost: 0 }
    row.count++
    row.cost += entry.usd
    rows.set(key, row)
    uncertain ||= entry.estimated !== false
  }
  return (
    <section className="st-card film-report" aria-label="Relatório do curta">
      <div className="st-banner">
        <h3>Relatório do curta</h3>
        <strong>
          {usd(p.spent)} {converted && ' · ≈ ' + converted}
        </strong>
      </div>
      <small>
        {p.shots.length} planos · {p.spendLog.length} lançamentos · montagem local com FFmpeg
      </small>
      <div className="st-actions">
        <label>
          Dólar em R${' '}
          <input
            inputMode="decimal"
            aria-label="Cotação em reais"
            placeholder={quote ? String(quote.rate).replace('.', ',') : 'Ex. 5,20'}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <small>
          {manual
            ? converted
              ? 'Cotação manual'
              : 'Informe um valor positivo'
            : quote
              ? 'BCB · venda em ' + quote.date
              : quote === null
                ? 'Sem cotação. Informe o valor manualmente.'
                : 'Consultando o Banco Central…'}
        </small>
      </div>
      {[...rows.entries()].map(([key, row]) => (
        <div key={key} className="film-service">
          <b>{row.stage}</b>
          <span>{row.model}</span>
          <small>× {row.count}</small>
          <strong>{usd(row.cost)}</strong>
        </div>
      ))}
      <small>
        Total registrado neste projeto, incluindo novas tentativas. {uncertain && 'Há estimativas ou lançamentos antigos sem confirmação. '}Conversão
        aproximada, sem taxas do cartão.
      </small>
    </section>
  )
}
