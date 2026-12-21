import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react'
import {
  AlertTriangle,
  Cable,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Download,
  Dices,
  Image as ImageIcon,
  Lock,
  Play,
  RotateCcw,
  Music,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { formatElapsed, formatUsd, useMediaUrl, useNow } from '../lib/hooks'
import { citeRef, durationBounds, pricePerSecond, takesSource, type VideoModelSpec, type VideoTask } from '../lib/models'
import { canDiscard, discardNode, estimateNode, fixInputs, gatherInputs, misfits, refKind, requestRun, resumeNode, stopNode, validate } from '../lib/runner'
import { getModel, useStore } from '../lib/store'
import { GEN_INPUTS, KIND_COLOR, KIND_LABEL, type AppNode, type DataKind, type GenData, type GenNode as GN, type MediaData } from '../lib/types'
import { Direction } from './Direction'
import { NodeShell, StatusPill } from './NodeShell'

const TASK_LABEL: Record<VideoTask, string> = { generate: 'Gerar', edit: 'Editar', extend: 'Estender' }

function Port({ id, label, kinds, children, hidden }: { id: string; label: string; kinds: DataKind[]; children?: React.ReactNode; hidden?: boolean }) {
  const color = KIND_COLOR[kinds[0]]
  const gradient = kinds.length > 1 ? `conic-gradient(${kinds.map((k, i) => `${KIND_COLOR[k]} ${(i * 360) / kinds.length}deg ${((i + 1) * 360) / kinds.length}deg`).join(',')})` : undefined
  return (
    <div className={`port ${hidden ? 'port--hidden' : ''}`}>
      <Handle
        type="target"
        position={Position.Left}
        id={id}
        className="vm-handle"
        style={{ ['--hc' as string]: color, background: gradient }}
        isConnectable={!hidden}
      />
      <span className="port__label" style={{ color }}>
        {label}
      </span>
      <span className="port__info">{children}</span>
    </div>
  )
}

const KIND_ICON = { image: ImageIcon, video: Video, audio: Music }
const KIND_PLURAL = { image: 'imagens', video: 'vídeos', audio: 'áudios' }

function RefThumb({ node, index, model }: { node: AppNode; index: number; model: VideoModelSpec }) {
  const kind = refKind(node)
  const Icon = KIND_ICON[kind]
  const d = node.data as MediaData & Partial<GenData>
  const src = useMediaUrl(
    node.type === 'generate' ? d.result?.mediaId : d.mode === 'file' ? d.mediaId : undefined,
    d.mode === 'url' ? d.url : undefined,
  )
  return (
    <div className="ref-chip" style={{ ['--c' as string]: KIND_COLOR[kind] }} title={`${citeRef(model, kind, index)} no prompt${d.label || d.name ? ` · ${d.label || d.name}` : ''}`}>
      {kind === 'image' && src ? <img src={src} alt="" /> : kind === 'video' && src ? <video src={src} muted /> : <span className="ref-chip__glyph"><Icon size={18} /></span>}
      <span className="ref-chip__tag">
        {model.citation === 'at' ? citeRef(model, kind, index) : `${KIND_LABEL[kind]} ${index}`}
      </span>
    </div>
  )
}

export function GenerateNode({ id, data, selected }: NodeProps<GN>) {
  const updateData = useStore((s) => s.updateData)
  // re-renderiza quando as conexões / nós ligados mudam
  const edges = useStore((s) => s.edges)
  const nodes = useStore((s) => s.nodes)
  useStore((s) => s.syncedModels)
  const freshModels = useStore((s) => s.freshModels.length)
  const updateInternals = useUpdateNodeInternals()
  const model = getModel(data.modelId)
  const p = data.params
  const run = data.run
  const busy = run.status === 'running'
  const canResume = !!run.jobId && (run.status === 'detached' || (run.status === 'error' && run.recoverable))
  const discardable = canDiscard(run)
  const now = useNow(busy)
  const resultUrl = useMediaUrl(data.result?.mediaId)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inputs = useMemo(() => gatherInputs(id), [id, edges, nodes])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const problems = useMemo(() => validate(id), [id, edges, nodes])

  const refsCount = { image: 0, video: 0, audio: 0 }
  const refIndex = { image: 0, video: 0, audio: 0 }
  for (const r of inputs.refs) refsCount[refKind(r)]++

  const refKinds = (['image', 'video', 'audio'] as const).filter((k) => (model.references[k] ?? 0) > 0)
  const showFirst = model.frameImages.includes('first_frame')
  const showLast = model.frameImages.includes('last_frame')
  const canSource = takesSource(model)
  const rate = pricePerSecond(model, data.params.resolution, { audio: data.params.generateAudio, references: inputs.refs.length > 0 })
  const wrongInputs = misfits(id).length

  // entradas ligadas aparecem mesmo quando o modelo não as aceita, para dar para desligar
  const linked = [inputs.firstFrame, inputs.lastFrame, inputs.source, inputs.refs[0]].map((x) => (x ? 1 : 0)).join('')
  useEffect(() => {
    updateInternals(id)
  }, [id, model.id, refKinds.length, showFirst, showLast, canSource, linked, data.collapsed, updateInternals])

  const b = durationBounds(model)
  const cost = estimateNode(id)
  const setParams = (patch: Partial<GenData['params']>) => updateData<GenData>(id, (d) => ({ params: { ...d.params, ...patch } }))

  const promptConnected = inputs.prompts.length > 0
  const collapsed = !!data.collapsed
  const configOpen = data.showConfig !== false
  const hasResult = !!resultUrl
  const status = busy ? (
    <StatusPill tone="run" busy>
      Gerando
    </StatusPill>
  ) : run.status === 'error' ? (
    <StatusPill tone="bad">Erro</StatusPill>
  ) : run.status === 'detached' ? (
    <StatusPill tone="warn">Parado</StatusPill>
  ) : data.result ? (
    <StatusPill tone="ok">Pronto</StatusPill>
  ) : problems.length > 0 ? (
    <StatusPill tone="warn">Incompleto</StatusPill>
  ) : (
    <StatusPill tone="idle">Pendente</StatusPill>
  )
  const step = stepOf(run.detail)

  return (
    <NodeShell
      id={id}
      icon={<Clapperboard size={14} />}
      title="Gerar vídeo"
      accent="var(--accent)"
      selected={selected}
      label={data.label}
      width={390}
      collapsed={collapsed}
      status={status}
      className={`gen-node ${busy ? 'is-busy' : ''}`}
    >
      {!collapsed && (
        <button className="model-select nodrag" onClick={() => useStore.getState().setPickingFor(id)} disabled={busy} aria-haspopup="dialog" title="Escolher o modelo de vídeo">
          <Sparkles size={13} />
          <span className="model-select__name">
            {model.vendor}: {model.name}
          </span>
          {freshModels > 0 && <span className="model-select__new">{freshModels === 1 ? '1 novo' : `${freshModels} novos`}</span>}
          {rate != null && <small>{formatUsd(Math.round(rate * 1000) / 1000)}/s</small>}
          <ChevronDown size={14} />
        </button>
      )}

      {hasResult && (
        <div className="result nodrag">
          <video src={resultUrl} controls={!collapsed} loop playsInline muted={collapsed} preload="metadata" />
          <div className="result__bar">
            <span className="muted ellipsis" title={data.result?.jobId}>
              {run.finishedAt && run.startedAt ? `gerado em ${formatElapsed(run.finishedAt - run.startedAt)}` : 'vídeo gerado'}
              {run.cost != null ? ` · custou ${formatUsd(run.cost)}` : ''}
            </span>
            <a className="btn btn--soft btn--sm" href={resultUrl} download={`${(data.label || 'video').replace(/\s+/g, '-')}-${data.result?.jobId}.mp4`}>
              <Download size={12} /> Baixar
            </a>
          </div>
        </div>
      )}

      {/* ---------- Entradas ---------- */}
      <div className={`ports ${collapsed ? 'ports--compact' : ''}`}>
        {!collapsed && <span className="ports__title">Entradas</span>}
        <Port id="prompt" label="Prompt" kinds={GEN_INPUTS.prompt.accepts}>
          {promptConnected ? `${inputs.prompts.length} texto${inputs.prompts.length > 1 ? 's' : ''}` : 'opcional · ou escreva abaixo'}
        </Port>
        <Port id="first_frame" label="Primeiro quadro" kinds={['image']} hidden={!showFirst && !inputs.firstFrame}>
          {!showFirst ? <em>não aceito por este modelo</em> : inputs.firstFrame ? '✓ conectado' : 'onde o vídeo começa'}
        </Port>
        <Port id="last_frame" label="Último quadro" kinds={['image']} hidden={!showLast && !inputs.lastFrame}>
          {!showLast ? <em>não aceito por este modelo</em> : inputs.lastFrame ? '✓ conectado' : 'onde o vídeo termina'}
        </Port>
        <Port id="refs" label="Referências" kinds={refKinds.length ? [...refKinds] : ['image']} hidden={!refKinds.length && !inputs.refs.length}>
          {refKinds.map((k) => (
            <span
              key={k}
              className="count"
              style={{ color: KIND_COLOR[k] }}
              title={model.refLimitUnknown ? `${refsCount[k]} ${KIND_PLURAL[k]} (a OpenRouter não informa o limite)` : `${refsCount[k]} de ${model.references[k]} ${KIND_PLURAL[k]}`}
            >
              {refsCount[k]}
              {!model.refLimitUnknown && `/${model.references[k]}`} {KIND_PLURAL[k]}
            </span>
          ))}
        </Port>
        <Port id="source" label="Vídeo base" kinds={['video']} hidden={!canSource && !inputs.source}>
          {!canSource ? <em>não aceito por este modelo</em> : inputs.source ? '✓ conectado' : model.upscale ? 'vídeo para ampliar' : model.requires?.includes('video') ? 'vídeo para editar' : 'para editar ou estender'}
        </Port>
      </div>

      {collapsed && (
        <div className="gen-summary">
          <span className="chip">{model.name}</span>
          {!model.lengthFrom && <span className="chip">{p.duration}s</span>}
          {p.resolution && <span className="chip">{p.resolution}</span>}
          {p.aspectRatio && <span className="chip">{p.aspectRatio}</span>}
        </div>
      )}

      {!collapsed && inputs.refs.length > 0 && (
        <div className="refs-row nodrag nowheel">
          {inputs.refs.map((r) => {
            const k = refKind(r)
            refIndex[k]++
            return <RefThumb key={r.id} node={r} index={refIndex[k]} model={model} />
          })}
        </div>
      )}

      {!collapsed && (
        <>
          <div className="field">
            <span className="field__label">Prompt</span>
            <textarea
              className="vm-textarea nodrag nowheel"
              rows={promptConnected ? 2 : 3}
              value={data.prompt}
              aria-label="Prompt do vídeo"
              placeholder={
                promptConnected
                  ? 'Texto adicional (opcional): é somado aos prompts conectados'
                  : inputs.refs.length
                    ? model.citation === 'at'
                      ? refsCount.video > 0 && model.editsByReference
                        ? 'Para editar: "Edit @Video1: troque o dia por uma noite chuvosa, mantendo o movimento da câmera". Ou cite: "a pessoa de @Image1 andando…"'
                        : 'Descreva a cena e cite as referências, ex.: "a pessoa de @Image1 dançando ao som de @Audio1"'
                      : 'Descreva a cena e cite as referências, ex.: "a pessoa da Image 1 dançando ao som do Audio 1"'
                    : 'Descreva o vídeo que você quer gerar…'
              }
              onChange={(e) => updateData(id, { prompt: e.target.value })}
            />
          </div>
          <Direction id={id} data={data} />

          {/* ---------- Configurações ---------- */}
          <button className="section-toggle nodrag" onClick={() => updateData(id, { showConfig: !configOpen })} aria-expanded={configOpen}>
            {configOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>Configurações</span>
            {!configOpen && (
              <span className="section-toggle__sum">
                {[model.lengthFrom ? '' : `${p.duration}s`, p.resolution, p.aspectRatio].filter(Boolean).join(' · ')}
                {model.audioOutput ? (p.generateAudio || model.audioAlways ? ' · áudio' : ' · mudo') : ''}
              </span>
            )}
          </button>
          {configOpen && (
          <div className="cfg">
            {model.lengthFrom ? (
              <p className="hint">O vídeo sai com a duração do {model.lengthFrom === 'audio' ? 'áudio ligado em Referências' : 'vídeo ligado em Vídeo base'}.</p>
            ) : (
            <div className="field">
              <span className="field__label field__label--row">
                <span>Duração</span>
                <b>
                  {p.duration}s{model.fps ? <em> · {p.duration * model.fps} quadros</em> : null}
                </b>
              </span>
              {b.list ? (
                <div className="seg nodrag wrap">
                  {b.list.map((d) => (
                    <button key={d} className={p.duration === d ? 'on' : ''} onClick={() => setParams({ duration: d })}>
                      {d}s
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  type="range"
                  className="vm-range nodrag"
                  aria-label="Duração em segundos"
                  min={b.min}
                  max={b.max}
                  step={1}
                  value={p.duration}
                  style={{ ['--pct' as string]: `${((p.duration - b.min) / (b.max - b.min || 1)) * 100}%` }}
                  onChange={(e) => setParams({ duration: Number(e.target.value) })}
                />
              )}
            </div>
            )}
            {model.upscale && (
              <div className="field">
                <span className="field__label field__label--row">
                  <span>Ampliar</span>
                  <b>{(p.upscaleFactor ?? 2).toLocaleString('pt-BR')}×</b>
                </span>
                <input
                  type="range"
                  className="vm-range nodrag"
                  aria-label="Quantas vezes ampliar"
                  min={model.upscale.min}
                  max={model.upscale.max}
                  step={0.5}
                  value={p.upscaleFactor ?? 2}
                  style={{ ['--pct' as string]: `${(((p.upscaleFactor ?? 2) - model.upscale.min) / (model.upscale.max - model.upscale.min || 1)) * 100}%` }}
                  onChange={(e) => setParams({ upscaleFactor: Number(e.target.value) })}
                />
              </div>
            )}
            {!!model.creativity?.length && (
              <div className="field">
                <span className="field__label">Criatividade</span>
                <div className="seg nodrag">
                  {model.creativity.map((c) => (
                    <button key={c} className={p.creativity === c ? 'on' : ''} onClick={() => setParams({ creativity: c })}>
                      {c === 0 ? 'Fiel ao original' : model.creativity!.length === 2 ? 'Criativa' : c}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="cfg__pair">
              {model.resolutions.length > 0 && (
                <div className="field">
                  <span className="field__label">Resolução</span>
                  <div className="seg nodrag wrap">
                    {model.resolutions.map((r) => (
                      <button key={r} className={p.resolution === r ? 'on' : ''} onClick={() => setParams({ resolution: r })}>
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {model.tasks.length > 1 && (
                <div className="field">
                  <span className="field__label">Modo</span>
                  <div className="seg nodrag">
                    {model.tasks.map((t) => (
                      <button key={t} className={p.task === t ? 'on' : ''} onClick={() => setParams({ task: t })}>
                        {TASK_LABEL[t]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {model.aspectRatios.length > 0 && (
              <div className="field">
                <span className="field__label">Proporção {inputs.firstFrame && <em>· segue o primeiro quadro</em>}</span>
                <div className={`seg nodrag wrap ${inputs.firstFrame ? 'disabled' : ''}`}>
                  {model.aspectRatios.map((a) => (
                    <button key={a} className={p.aspectRatio === a ? 'on' : ''} onClick={() => setParams({ aspectRatio: a })} title={a}>
                      <span className="ar" style={arStyle(a)} />
                      {a}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="field-row">
              {model.audioOutput && model.audioAlways ? (
                <span className="toggle on is-fixed" title={`${model.name} sempre gera o áudio junto com o vídeo (não dá para desligar)`}>
                  <Volume2 size={14} /> Áudio sempre incluso
                </span>
              ) : model.audioOutput ? (
                <button className={`toggle nodrag ${p.generateAudio ? 'on' : ''}`} aria-pressed={p.generateAudio} onClick={() => setParams({ generateAudio: !p.generateAudio })}>
                  {p.generateAudio ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  {p.generateAudio ? 'Com áudio' : 'Sem áudio'}
                </button>
              ) : null}
              {model.seed && (
                <div className="seed nodrag">
                  <Dices size={14} />
                  <input
                    className="vm-input"
                    type="number"
                    aria-label="Seed"
                    placeholder="seed aleatória"
                    value={p.seed ?? ''}
                    onChange={(e) => setParams({ seed: e.target.value === '' ? undefined : Number(e.target.value), lockSeed: e.target.value !== '' })}
                  />
                  <button className={`icon-btn ${p.lockSeed ? 'on' : ''}`} aria-pressed={p.lockSeed} title={p.lockSeed ? 'Seed travada (repete o resultado)' : 'Seed nova a cada geração'} onClick={() => setParams({ lockSeed: !p.lockSeed })}>
                    {p.lockSeed ? <Lock size={13} /> : <Unlock size={13} />}
                  </button>
                </div>
              )}
            </div>
          </div>
          )}

          <details className="advanced nodrag" open={data.showAdvanced} onToggle={(e) => updateData(id, { showAdvanced: (e.target as HTMLDetailsElement).open })}>
            <summary>Avançado</summary>
            {model.qualities?.length ? (
              <div className="field">
                <span className="field__label">Qualidade</span>
                <div className="seg">
                  {model.qualities.map((q) => (
                    <button key={q} className={p.quality === q ? 'on' : ''} onClick={() => setParams({ quality: p.quality === q ? undefined : q })}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="field">
              <span className="field__label">
                Parâmetros do provedor (JSON em <code>provider.options</code>)
              </span>
              <textarea
                className="vm-textarea mono nowheel"
                rows={3}
                aria-label="Parâmetros do provedor em JSON"
                placeholder={'{ "alibaba": { "negative_prompt": "borrado, texto" } }'}
                value={p.extraJson ?? ''}
                onChange={(e) => setParams({ extraJson: e.target.value })}
              />
              {model.passthrough?.length ? <span className="hint">Aceitos: {model.passthrough.join(', ')}</span> : null}
            </div>
            <p className="hint">{model.description}</p>
          </details>
        </>
      )}

      {/* ---------- Avisos ---------- */}
      {problems.length > 0 && !busy && !collapsed && (
        <div className="notice notice--warn">
          <AlertTriangle size={14} />
          <span>
            {problems[0]}
            {problems.length > 1 && <small> e mais {problems.length - 1}</small>}
          </span>
          {wrongInputs > 0 && (
            <button className="btn btn--soft btn--sm nodrag" onClick={() => fixInputs(id)} title="Passa para Referências o que o modelo aceitar e desliga o resto. Dá para desfazer com Ctrl+Z.">
              <Cable size={12} /> Ajustar ligações
            </button>
          )}
        </div>
      )}
      {run.status === 'error' && run.error && (
        <div className="notice notice--bad" role="alert">
          <AlertTriangle size={14} /> <span className="notice__text">{run.error}</span>
        </div>
      )}
      {run.status === 'detached' && (
        <div className="notice notice--warn">
          <AlertTriangle size={14} />
          <span>
            Você parou de acompanhar, mas o vídeo continua sendo gerado (e cobrado) na OpenRouter. Clique em Retomar para buscá-lo sem pagar de novo, ou na
            lixeira para descartá-lo deste nó.
          </span>
        </div>
      )}

      {busy && (
        <div className="progress">
          <div className="progress__steps" aria-hidden="true">
            {STEPS.map((_, i) => (
              <i key={i} className={i < step ? 'done' : i === step ? 'now' : ''} />
            ))}
          </div>
          <div className="progress__text">
            <span>
              {run.detail ?? 'processando'}…{run.progress != null ? ` ${Math.round(run.progress)}%` : ''}
            </span>
            <span>{run.startedAt ? formatElapsed(now - run.startedAt) : ''}</span>
          </div>
        </div>
      )}

      {/* ---------- Rodapé: custo e ação ---------- */}
      <div className="run-bar">
        <div className="run-bar__info">
          <span className="cost" title="Estimativa: segundos gerados x preço por segundo, mais o vídeo enviado quando o modelo cobra por ele">
            {cost == null ? 'Preço a confirmar' : `≈ ${formatUsd(Math.round(cost * 10000) / 10000)}`}
          </span>
          <span className="muted">{run.status === 'done' && run.cost != null ? `custou ${formatUsd(run.cost)}` : 'estimativa'}</span>
        </div>
        {busy ? (
          <div className="run-actions">
            <button
              className="btn btn--ghost nodrag"
              onClick={() => stopNode(id)}
              title={
                run.jobId
                  ? 'Só para de acompanhar aqui. A OpenRouter não permite cancelar: o vídeo continua sendo gerado e cobrado, e você pode retomar depois.'
                  : run.detail === 'enviando'
                    ? 'O pedido está sendo enviado agora. Se ele chegar à OpenRouter, o nó guarda o job para você retomar ou descartar.'
                    : 'Cancela antes de enviar: nada é cobrado.'
              }
            >
              <Square size={13} /> {run.jobId ? 'Parar de acompanhar' : 'Parar'}
            </button>
            {discardable && <DiscardButton id={id} />}
          </div>
        ) : canResume ? (
          <div className="run-actions">
            <button className="btn btn--primary nodrag" onClick={() => resumeNode(id)} title="Busca o vídeo que já foi enviado. Não cobra de novo.">
              <RotateCcw size={14} /> Retomar
            </button>
            <button className="btn btn--ghost nodrag" disabled={problems.length > 0} onClick={() => requestRun([id])} title="Envia um vídeo novo (cobra de novo)">
              Gerar novo
            </button>
            <DiscardButton id={id} />
          </div>
        ) : (
          <div className="run-actions">
            {discardable && <DiscardButton id={id} />}
            <button className={`btn nodrag ${data.result ? 'btn--soft' : 'btn--primary'}`} disabled={problems.length > 0} onClick={() => requestRun([id])}>
              <Play size={14} /> {data.result ? 'Gerar de novo' : 'Gerar'}
            </button>
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR.video }} title="Saída de vídeo: use como Vídeo base de outro nó para editar ou estender" />
    </NodeShell>
  )
}

/** Lixeira: descarta o vídeo pendente (ou o aviso de erro) do nó, sem enviar nada. */
function DiscardButton({ id }: { id: string }) {
  return (
    <button
      className="icon-btn danger nodrag"
      onClick={() => void discardNode(id)}
      title="Descartar: o vídeo pendente (ou o aviso) some deste nó. Não envia nada e não gera de novo. A OpenRouter não permite cancelar um vídeo já enviado."
      aria-label="Descartar vídeo pendente"
    >
      <Trash2 size={14} />
    </button>
  )
}

const STEPS = ['enviando', 'na fila', 'gerando', 'finalizando', 'baixando']

/** Em que etapa do envio o nó está (para a barrinha de progresso). */
function stepOf(detail?: string) {
  const d = detail ?? ''
  if (d.startsWith('envi')) return 0
  if (d.startsWith('na fila')) return 1
  if (d.startsWith('finaliz')) return 3
  if (d.startsWith('baixando')) return 4
  return 2
}

function arStyle(a: string) {
  const [w, h] = a.split(':').map(Number)
  if (!w || !h) return {}
  const s = 12 / Math.max(w, h)
  return { width: `${w * s}px`, height: `${h * s}px` }
}
