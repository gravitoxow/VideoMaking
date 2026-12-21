import { AlertTriangle, Film } from 'lucide-react'
import { useMemo, useState } from 'react'
import { refreshIfOld, syncCatalog } from '../lib/catalog'
import { highlights, isNew, modelKind, QUALITY, QUALITY_DATE, RANKING_SNAPSHOT } from '../lib/highlights'
import { formatDate, formatUsd } from '../lib/hooks'
import { durationBounds, estimateCost, nearestDuration, nearestResolution, pricePerSecond, takesSource, type VideoModelSpec } from '../lib/models'
import { gatherInputs, refKind } from '../lib/runner'
import { allModels, fitParams, useStore } from '../lib/store'
import type { GenData } from '../lib/types'
import { Catalog } from './Catalog'

type Need = 'frame' | 'last' | 'refs' | 'audio' | 'source'
const NEEDS: Record<Need, { label: string; ok: (m: VideoModelSpec) => boolean }> = {
  frame: { label: 'Primeiro quadro', ok: (m) => m.frameImages.includes('first_frame') },
  last: { label: 'Último quadro', ok: (m) => m.frameImages.includes('last_frame') },
  refs: { label: 'Referências', ok: (m) => (m.references.image ?? 0) > 0 && !m.refsUnconfirmed },
  audio: { label: 'Gera áudio', ok: (m) => m.audioOutput },
  source: { label: 'Edita vídeo', ok: takesSource },
}

export function CanvasModelPicker() {
  const id = useStore((s) => s.pickingFor)
  const node = useStore((s) => s.nodes.find((n) => n.id === id))
  return node?.type === 'generate' ? <Picker key={node.id} id={node.id} data={node.data as GenData} /> : null
}

function Picker({ id, data }: { id: string; data: GenData }) {
  const close = () => useStore.setState({ pickingFor: null, freshModels: [] })
  const synced = useStore((s) => s.syncedModels)
  const syncedAt = useStore((s) => s.syncedAt)
  const ranking = useStore((s) => s.ranking)
  // guarda o que era novidade ao abrir: fechar a janela marca tudo como visto
  const [fresh] = useState(() => new Set(useStore.getState().freshModels))
  const [needs, setNeeds] = useState<Need[]>([])
  useState(() => refreshIfOld(10 * 60_000))

  const p = data.params
  const inputs = gatherInputs(id)
  const ids = ranking?.ids ?? RANKING_SNAPSHOT.ids
  const options = useMemo(() => {
    const byQuality = Object.keys(QUALITY).sort((a, b) => QUALITY[b] - QUALITY[a])
    return allModels()
      .filter((m) => needs.every((n) => NEEDS[n].ok(m)))
      .map((m) => {
        const res = nearestResolution(m, p.resolution)
        const rate = pricePerSecond(m, res, { audio: p.generateAudio })
        const used = ids.indexOf(m.id)
        const rated = byQuality.indexOf(m.id)
        return {
          key: m.id,
          name: m.name,
          detail: `${m.vendor} · ${m.id}`,
          active: m.id === data.modelId,
          price: rate == null ? 'Preço não informado' : `${m.priceApprox ? '≈ ' : ''}${formatUsd(Math.round(rate * 1000) / 1000)}/s${res ? ` · ${res}` : ''}`,
          badges: [
            ...(fresh.has(m.id) ? ['Acabou de chegar'] : isNew(m) ? ['Novo'] : []),
            ...(used >= 0 && used < 10 ? [`${used + 1}º em uso`] : []),
            ...(rated >= 0 && rated < 10 ? [`${rated + 1}º em nota`] : []),
          ],
          m,
          res,
          rate,
        }
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synced, ranking, needs, data.modelId, p.resolution, p.generateAudio, fresh])
  type Opt = (typeof options)[number]

  /** Ligações que o modelo não aceita. */
  const loses = (m: VideoModelSpec) => [
    ...(inputs.firstFrame && !m.frameImages.includes('first_frame') ? ['primeiro quadro'] : []),
    ...(inputs.lastFrame && !m.frameImages.includes('last_frame') ? ['último quadro'] : []),
    ...(['image', 'video', 'audio'] as const).filter((k) => !m.references[k] && inputs.refs.some((r) => refKind(r) === k)).map((k) => `referência de ${{ image: 'imagem', video: 'vídeo', audio: 'áudio' }[k]}`),
    ...(inputs.source && !takesSource(m) ? ['vídeo base'] : []),
  ]

  return (
    <Catalog<Opt>
      title="Modelo de vídeo"
      icon={Film}
      subtitle="Todos os modelos de vídeo da OpenRouter. Os preços seguem a resolução deste nó."
      options={options}
      filters={{ top: 'Destaques', all: 'Todos', new: 'Recentes', cheap: 'Menor preço' }}
      initial={needs.length ? 'all' : 'top'}
      sections={(list, filter) => {
        if (filter !== 'top') return null
        const byId = new Map(list.map((o) => [o.key, o]))
        // a lista mostra só a primeira etiqueta: em "Mais usados" é a posição, mesmo que o modelo também seja novo
        const first = (o: Opt, tag: string) => ({ ...o, badges: [...o.badges].sort((a, b) => Number(b.endsWith(tag)) - Number(a.endsWith(tag))) })
        const tags: Record<string, string> = { 'Mais usados': 'em uso', 'Mais bem avaliados': 'em nota' }
        return highlights(list.map((o) => o.m), ids).map((s) => ({
          title: s.title,
          note: s.note,
          options: s.models.map((m) => first(byId.get(m.id)!, tags[s.title] ?? 'Novo')),
        }))
      }}
      filterList={(l, k) => {
        if (k === 'new') return l.sort((a, b) => (b.m.created ?? 0) - (a.m.created ?? 0))
        if (k === 'cheap') return l.sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity))
        return l.sort((a, b) => a.m.vendor.localeCompare(b.m.vendor) || (b.m.created ?? 0) - (a.m.created ?? 0))
      }}
      mode={
        <div className="catalog-needs" role="group" aria-label="Mostrar só modelos que aceitam">
          Precisa de:
          {(Object.keys(NEEDS) as Need[]).map((n) => (
            <button key={n} aria-pressed={needs.includes(n)} onClick={() => setNeeds(needs.includes(n) ? needs.filter((x) => x !== n) : [...needs, n])}>
              {NEEDS[n].label}
            </button>
          ))}
        </div>
      }
      reload={async () => {
        if (!(await syncCatalog(true))) throw new Error('A OpenRouter não respondeu. Mostrando a última lista.')
      }}
      onClose={close}
      choose={async ({ m }) => {
        useStore.getState().updateData<GenData>(id, (d) => ({ modelId: m.id, params: fitParams(m, d.params) }))
      }}
      action={(o) => (o.active ? 'Modelo em uso' : 'Usar neste nó')}
      disabled={(o) => !!o.active}
      footnote={syncedAt ? `Catálogo atualizado em ${formatDate(syncedAt)}` : 'Sem internet: mostrando só os modelos embutidos'}
    >
      {({ m, res, rate }) => {
        const b = durationBounds(m)
        const seconds = nearestDuration(m, p.duration)
        const lost = loses(m)
        const max = (k: 'image' | 'video' | 'audio') => m.references[k] ?? 0
        return (
          <>
            <div className="catalog-price">
              <b>{rate == null ? 'Preço não informado' : m.lengthFrom ? `${formatUsd(rate)}/s` : `≈ ${formatUsd(estimateCost(m, res, seconds, 0, { audio: p.generateAudio }))}`}</b>
              <span>
                {m.lengthFrom ? `conforme a duração do ${m.lengthFrom === 'audio' ? 'áudio' : 'vídeo'} que você enviar` : `para ${seconds}s${res ? ` em ${res}` : ''}${m.priceApprox ? ' · cobrado por tokens' : ''}`}
              </span>
            </div>
            {lost.length > 0 && (
              <div className="notice notice--warn">
                <AlertTriangle size={14} />
                <span>Não aceita o que está ligado neste nó: {lost.join(', ')}. Você poderá ajustar as ligações depois de escolher.</span>
              </div>
            )}
            <dl>
              <Row k="O que faz" v={modelKind(m)} />
              <Row k="Duração" v={m.lengthFrom ? `Igual ao ${m.lengthFrom === 'audio' ? 'áudio' : 'vídeo'}` : b.list ? `${b.list.join(', ')} s` : `${b.min} a ${b.max} s`} />
              <Row k="Resolução" v={m.resolutions.join(' · ') || (m.upscale ? `Até ${m.upscale.max}× a original` : 'Igual à do vídeo')} />
              <Row k="Formato" v={m.aspectRatios.join(' · ') || 'Segue o original'} />
              <Row k="Quadros" v={m.frameImages.length === 2 ? 'Primeiro e último' : m.frameImages.length ? 'Primeiro' : 'Não'} />
              <Row
                k="Referências"
                v={
                  m.refsUnconfirmed
                    ? 'Não confirmado'
                    : (['image', 'video', 'audio'] as const)
                        .filter((k) => max(k))
                        .map((k) => `${m.refLimitUnknown ? '' : `${max(k)} `}${{ image: 'imagens', video: 'vídeos', audio: 'áudios' }[k]}`)
                        .join(', ') || 'Não'
                }
              />
              <Row k="Áudio" v={m.audioAlways ? 'Sempre incluso' : m.audioOutput ? 'Opcional' : m.requires?.includes('audio') ? 'O que você enviar' : 'Não gera'} />
              {QUALITY[m.id] && <Row k="Nota" v={`${QUALITY[m.id]} Elo · ${QUALITY_DATE}`} />}
              {m.created && <Row k="Na OpenRouter desde" v={new Date(m.created * 1000).toLocaleDateString('pt-BR')} />}
            </dl>
            <p>
              <a href={`https://openrouter.ai/${m.id}`} target="_blank" rel="noreferrer">
                Ver exemplos na OpenRouter ↗
              </a>
            </p>
            {m.description && <p lang="en">{m.description}</p>}
          </>
        )
      }}
    </Catalog>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}
