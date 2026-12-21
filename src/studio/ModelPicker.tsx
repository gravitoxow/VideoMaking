import { Bot, Film, Images, Scissors } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Catalog, Tabs } from '../components/Catalog'
import { call, durationLabel, rateOf, useStudio, type Settings, type TextModel } from './api'
import { Notice, usd } from './ui'

export function VideoModelPicker({ onClose, seconds, resolution }: { onClose: () => void; seconds: number; resolution: string }) {
  const { videoModels, settings, saveSettings, loadModels, project } = useStudio()
  const blocked = useBlocked()
  const aspect = project?.idea.aspect
  const options = videoModels.map((m) => {
    const res = m.resolutions.includes(resolution) ? resolution : (m.resolutions[0] ?? resolution)
    const rate = rateOf(m, res)
    return {
      ...m,
      key: m.id,
      detail: m.vendor + ' · ' + m.id,
      active: m.id === settings?.videoModel,
      res,
      rate,
      price: rate == null ? 'Sem preço' : usd(rate) + '/s',
    }
  })
  return (
    <Catalog
      blocked={blocked}
      footnote={FOOTNOTE}
      title="Modelo de vídeo"
      icon={Film}
      subtitle={
        'Compare o custo para ' + seconds + 's em ' + resolution + '. O cálculo final considera a duração e a resolução aceitas em cada plano.'
      }
      options={options}
      filters={{ all: 'Todos', rec: 'Recomendados', new: 'Recentes', cheap: 'Menor preço' }}
      initial="all"
      filterList={(l, k) => {
        if (k === 'rec') return l.filter((m) => m.badges.length || m.studioCompatible).sort((a, b) => b.badges.length - a.badges.length)
        if (k === 'new') return l.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        if (k === 'cheap') return l.sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity))
        return l.sort((a, b) => Number(b.active) - Number(a.active))
      }}
      reload={() => loadModels(true)}
      onClose={onClose}
      choose={(m) => saveSettings({ videoModel: m.id })}
      action={(m) => (m.active ? 'Modelo em uso' : 'Usar para vídeos')}
      disabled={(m) => m.active}
    >
      {(m) => (
        <>
          <div className="catalog-price">
            <b>{m.rate == null ? 'Sem preço' : '≈ ' + usd(m.rate * seconds)}</b>
            <span>
              {m.price} · {m.res}
              {m.priceApprox ? ' · estimativa' : ''}
            </span>
          </div>
          <dl>
            <div>
              <dt>Duração</dt>
              <dd>{durationLabel(m.durations)}</dd>
            </div>
            <div>
              <dt>Resolução</dt>
              <dd>{m.resolutions.join(' · ') || 'Não informada'}</dd>
            </div>
            <div>
              <dt>Formato</dt>
              <dd>{m.aspects.join(' · ') || 'Não informado'}</dd>
            </div>
            <div>
              <dt>Quadro inicial</dt>
              <dd>{m.frames.includes('first_frame') ? 'Sim' : 'Não'}</dd>
            </div>
            <div>
              <dt>Referências</dt>
              <dd>{m.refImages == null ? 'Limite não informado' : m.refImages === 0 ? 'Não' : 'Até ' + m.refImages}</dd>
            </div>
            <div>
              <dt>Áudio</dt>
              <dd>{m.audio ? 'Sim' : 'Não'}</dd>
            </div>
          </dl>
          {m.rate == null && <Notice tone="warn">Sem estimativa, a geração fica bloqueada.</Notice>}
          {aspect && m.aspects.length > 0 && !m.aspects.includes(aspect) && (
            <Notice tone="warn">O projeto está em {aspect}. Este modelo exige outro formato.</Notice>
          )}
          {!m.studioCompatible && <Notice tone="warn">Controle limitado da continuidade visual.</Notice>}
          {m.description && <p>{m.description}</p>}
          {m.priceRaw && m.rate == null && (
            <details>
              <summary>Dados de preço</summary>
              {Object.entries(m.priceRaw).map(([k, v]) => (
                <p key={k}>
                  {k} · {v}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </Catalog>
  )
}

type TextFieldId = 'directorFast' | 'directorSmart' | 'editorModel'
const textTasks: Record<TextFieldId, string> = {
  directorFast: 'Ideias, revisões e textos de publicação.',
  directorSmart: 'Roteiro, Bíblia visual, planos e conversas sobre as cenas.',
  editorModel: 'Ordem dos planos, cortes, transições e cartelas.',
}
const FOOTNOTE = 'A escolha vale para todo o Estúdio.'
const useBlocked = () => useStudio((s) => !!s.busy || !!s.project?.busy || !!s.project?.active)
const textCost = (m: TextModel) => (3000 * m.promptPrice + 4000 * m.completionPrice) / 1e6

export function TextModelPicker({ field: initial, onClose }: { field: TextFieldId; onClose: () => void }) {
  const { models, featured, settings, roles, saveSettings, loadModels } = useStudio()
  const blocked = useBlocked()
  const [field, setField] = useState(initial)
  const editor = field === 'editorModel'
  const current = settings?.[field] || ''
  const used = current || (field === 'directorFast' ? roles?.fast : editor ? roles?.editor : roles?.smart)
  const highlights = new Map(featured.map((m) => [m.id, m]))
  const options = models.map((m) => ({
    ...m,
    ...highlights.get(m.id),
    key: m.id,
    active: m.id === used,
    detail: m.id,
    price: '≈ ' + usd(textCost(m)),
  }))
  return (
    <Catalog
      blocked={blocked}
      footnote={FOOTNOTE}
      key={field}
      title={editor ? 'Modelo de edição' : 'Modelos do Diretor'}
      icon={editor ? Scissors : Bot}
      subtitle={textTasks[field]}
      mode={
        !editor ? (
          <Tabs
            options={{ directorSmart: 'Roteiro e planos', directorFast: 'Ideias e revisões' }}
            selected={field}
            change={(key) => setField(key as TextFieldId)}
          />
        ) : null
      }
      options={options}
      filters={{ all: 'Todos', rec: 'Destaques', cheap: 'Menor preço', new: 'Recentes' }}
      filterList={(l, k) => {
        if (k === 'rec') return l.filter((m) => highlights.has(m.id))
        if (k === 'new') return l.sort((a, b) => b.created - a.created)
        if (k === 'cheap') return l.sort((a, b) => textCost(a) - textCost(b))
        return l.sort((a, b) => Number(b.active) - Number(a.active) || Number(highlights.has(b.id)) - Number(highlights.has(a.id)))
      }}
      reload={() => loadModels(true)}
      onClose={onClose}
      choose={(m) => saveSettings({ [field]: m.id })}
      auto={current ? () => saveSettings({ [field]: '' }) : undefined}
      disabled={(m) => current === m.id}
      action={(m) => (current === m.id ? 'Modelo em uso' : m.active ? 'Fixar este modelo' : editor ? 'Usar na edição' : 'Usar no Diretor')}
    >
      {(m) => (
        <>
          <div className="catalog-price">
            <b>{m.price}</b>
            <span>por consulta de exemplo</span>
          </div>
          <p>Estimativa para 3 mil tokens de entrada e 4 mil de saída. O gasto real varia com o roteiro.</p>
          <dl>
            <div>
              <dt>Entrada / 1M</dt>
              <dd>{usd(m.promptPrice)}</dd>
            </div>
            <div>
              <dt>Saída / 1M</dt>
              <dd>{usd(m.completionPrice)}</dd>
            </div>
          </dl>
          {m.note && <p>{m.note}</p>}
          {!current && <Notice>Seleção automática ativa. O modelo pode mudar conforme o catálogo.</Notice>}
        </>
      )}
    </Catalog>
  )
}

export function ImageModelPicker({ initialFrame, onClose, configure }: { initialFrame: boolean; onClose: () => void; configure: () => void }) {
  const { settings, imageModels, hasGeminiKey, saveSettings } = useStudio()
  const blocked = useBlocked()
  const [frame, setFrame] = useState(initialFrame)
  const [imageCost, setImageCost] = useState(String(settings?.imageCostUsd ?? 0.04))
  const [frameCost, setFrameCost] = useState(String(settings?.frameProvider ? settings.frameCostUsd : (settings?.imageCostUsd ?? 0.04)))
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    let active = true
    call<{ images: typeof imageModels }>('GET', '/image-models').then(
      ({ images }) => {
        if (active && images.length) useStudio.setState({ imageModels: images })
      },
      () => {
        if (active) setOffline(true)
      },
    )
    return () => {
      active = false
    }
  }, [])
  async function reload() {
    const { images } = await call<{ images: typeof imageModels }>('GET', '/image-models')
    if (images.length) useStudio.setState({ imageModels: images })
    setOffline(!images.length)
  }
  const separate = frame && !!settings?.frameProvider
  const google = (separate ? settings?.frameProvider : settings?.imageProvider) === 'gemini'
  const current = separate ? settings?.frameModel : google ? settings?.imageModelGemini : settings?.imageModelOpenrouter
  const cost = frame ? frameCost : imageCost
  const valid = Number(cost) >= 0.01 && Number(cost) <= 2
  const savedCost = separate ? settings?.frameCostUsd : settings?.imageCostUsd
  const cards = imageModels.map((m) => ({ ...m, google: false, references: m.references as boolean | undefined }))
  if (settings) {
    for (const id of [settings.imageModelOpenrouter, ...(settings.frameProvider === 'openrouter' ? [settings.frameModel] : [])]) {
      if (id && !cards.some((m) => m.id === id)) cards.push({ id, name: id, google: false, created: 0, references: undefined })
    }
    for (const id of new Set([
      settings.imageModelGemini,
      'gemini-2.5-flash-image',
      ...(settings.frameProvider === 'gemini' ? [settings.frameModel] : []),
    ])) {
      if (id) cards.push({ id, name: id, google: true, created: 0, references: id === 'gemini-2.5-flash-image' ? true : undefined })
    }
  }
  const options = cards.map((m) => ({
    ...m,
    key: String(m.google) + m.id,
    active: m.google === google && m.id === current,
    detail: (m.google ? 'Google AI Studio' : 'OpenRouter') + ' · ' + m.id,
    badges: m.references ? ['Referências'] : [],
  }))
  const same = (m: (typeof options)[number]) => m.active && (!frame || separate) && Number(cost) === savedCost
  const needsKey = (m: (typeof options)[number]) => m.google && !hasGeminiKey
  async function choose(m: (typeof options)[number]) {
    if (needsKey(m)) return
    const patch: Partial<Settings> = frame
      ? { frameProvider: m.google ? 'gemini' : 'openrouter', frameModel: m.id, frameCostUsd: Number(cost) }
      : {
          imageProvider: m.google ? 'gemini' : 'openrouter',
          ...(m.google ? { imageModelGemini: m.id } : { imageModelOpenrouter: m.id }),
          imageCostUsd: Number(cost),
        }
    await saveSettings(patch)
  }
  return (
    <Catalog
      blocked={blocked}
      footnote={FOOTNOTE}
      key={frame ? 'frame' : 'image'}
      options={options}
      title="Modelos de imagem"
      icon={Images}
      subtitle={
        frame
          ? 'Combine personagens e cenários em um quadro inicial para cada plano.'
          : 'Crie as referências de personagens, cenários e objetos da Bíblia.'
      }
      mode={
        <div className="catalog-mode">
          <Tabs
            options={{ image: 'Elementos da Bíblia', frame: 'Quadros iniciais' }}
            selected={frame ? 'frame' : 'image'}
            change={(id) => setFrame(id === 'frame')}
          />
          {frame && !separate && <small>Acompanha o modelo dos elementos</small>}
        </div>
      }
      filters={{ all: 'Todos', refs: 'Com referências', router: 'OpenRouter', google: 'Google' }}
      filterList={(l, k) =>
        l
          .filter((m) => k === 'all' || (k === 'refs' ? m.references : k === 'google' ? m.google : !m.google))
          .sort((a, b) => Number(b.active) - Number(a.active) || b.created - a.created)
      }
      reload={reload}
      onClose={onClose}
      configure={configure}
      auto={separate ? () => saveSettings({ frameProvider: '', frameModel: '' }) : undefined}
      autoLabel="Seguir os elementos"
      extra={
        (offline || !imageModels.length) && <div className="catalog-error">Catálogo indisponível. Mostrando a última lista e opções locais.</div>
      }
      choose={choose}
      action={(m) =>
        needsKey(m)
          ? 'Configure a chave Google'
          : frame && m.references === false
            ? 'Sem suporte a referências'
            : same(m)
              ? 'Modelo em uso'
              : frame
                ? 'Usar para quadros iniciais'
                : 'Usar nos elementos'
      }
      disabled={(m) => needsKey(m) || same(m) || !valid || (frame && m.references === false)}
    >
      {(m) => (
        <>
          <dl>
            <div>
              <dt>Provedor</dt>
              <dd>{m.google ? 'Google AI Studio' : 'OpenRouter'}</dd>
            </div>
            <div>
              <dt>Referências</dt>
              <dd>{m.references ? 'Aceita imagens' : m.references === false ? 'Somente texto' : 'Não confirmado'}</dd>
            </div>
          </dl>
          {m.references !== true && (
            <Notice tone="warn">
              {m.references === false
                ? 'Este modelo não pode ajustar imagens nem combinar as referências dos planos.'
                : 'Verifique o suporte a referências antes de usar para ajustes ou quadros iniciais.'}
            </Notice>
          )}
          {needsKey(m) && (
            <button className="btn btn--sm" onClick={configure}>
              Configurar chave Google
            </button>
          )}
          <label className="st-field">
            <span>{frame ? 'Estimativa por quadro (US$)' : 'Estimativa por imagem (US$)'}</span>
            <input
              type="number"
              min={0.01}
              max={2}
              step={0.01}
              value={cost}
              aria-invalid={!valid}
              onChange={(e) => (frame ? setFrameCost : setImageCost)(e.target.value)}
            />
            {!valid && <small className="bad">Escolha um valor entre US$ 0,01 e US$ 2,00.</small>}
          </label>
          <p>
            Use uma estimativa para o orçamento. O valor real entra no histórico quando a API informa o custo. As imagens prontas são preservadas.
          </p>
        </>
      )}
    </Catalog>
  )
}
