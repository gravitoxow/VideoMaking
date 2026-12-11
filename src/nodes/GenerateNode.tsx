import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react'
import {
  AlertTriangle,
  ChevronDown,
  Clapperboard,
  Download,
  Dices,
  Lock,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { formatElapsed, formatUsd, useMediaUrl, useNow } from '../lib/hooks'
import { durationBounds, estimateCost, type VideoTask } from '../lib/models'
import { gatherInputs, refKind, requestRun, resumeNode, stopNode, validate } from '../lib/runner'
import { allModels, getModel, useStore } from '../lib/store'
import { GEN_INPUTS, KIND_COLOR, KIND_LABEL, type AppNode, type DataKind, type GenData, type GenNode as GN, type MediaData } from '../lib/types'
import { NodeShell } from './NodeShell'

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

function RefThumb({ node, index }: { node: AppNode; index: number }) {
  const kind = refKind(node)
  const d = node.data as MediaData & Partial<GenData>
  const src = useMediaUrl(
    node.type === 'generate' ? d.result?.mediaId : d.mode === 'file' ? d.mediaId : undefined,
    d.mode === 'url' ? d.url : undefined,
  )
  return (
    <div className="ref-chip" style={{ ['--c' as string]: KIND_COLOR[kind] }} title={d.label || d.name || ''}>
      {kind === 'image' && src ? <img src={src} alt="" /> : kind === 'video' && src ? <video src={src} muted /> : <span className="ref-chip__glyph">♪</span>}
      <span className="ref-chip__tag">
        {KIND_LABEL[kind]} {index}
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
  const updateInternals = useUpdateNodeInternals()
  const model = getModel(data.modelId)
  const p = data.params
  const run = data.run
  const busy = run.status === 'running'
  const canResume = !!run.jobId && (run.status === 'detached' || (run.status === 'error' && run.recoverable))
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
  const canSource = model.tasks.some((t) => t !== 'generate')

  useEffect(() => {
    updateInternals(id)
  }, [id, model.id, refKinds.length, showFirst, showLast, canSource, updateInternals])

  const b = durationBounds(model)
  const cost = estimateCost(model, p.resolution, p.duration)
  const setParams = (patch: Partial<GenData['params']>) => updateData<GenData>(id, (d) => ({ params: { ...d.params, ...patch } }))

  function changeModel(modelId: string) {
    const m = getModel(modelId)
    const bb = durationBounds(m)
    updateData<GenData>(id, (d) => ({
      modelId,
      params: {
        ...d.params,
        duration: bb.list ? (bb.list.includes(d.params.duration) ? d.params.duration : m.defaultDuration) : Math.min(bb.max, Math.max(bb.min, d.params.duration)),
        resolution: m.resolutions.includes(d.params.resolution ?? '') ? d.params.resolution : m.defaultResolution ?? m.resolutions[0],
        aspectRatio: m.aspectRatios.includes(d.params.aspectRatio ?? '') ? d.params.aspectRatio : m.defaultAspectRatio ?? m.aspectRatios[0],
        task: m.tasks.includes(d.params.task) ? d.params.task : 'generate',
        generateAudio: m.audioOutput ? d.params.generateAudio : false,
      },
    }))
  }

  const promptConnected = inputs.prompts.length > 0

  return (
    <NodeShell
      id={id}
      icon={<Clapperboard size={14} />}
      title="Gerar vídeo"
      accent={KIND_COLOR.video}
      selected={selected}
      label={data.label}
      width={380}
      className={`gen-node ${busy ? 'is-busy' : ''}`}
    >
      <label className="model-select nodrag">
        <Sparkles size={13} />
        <select value={model.id} onChange={(e) => changeModel(e.target.value)}>
          {allModels().map((m) => (
            <option key={m.id} value={m.id}>
              {m.vendor}: {m.name}
            </option>
          ))}
        </select>
        <ChevronDown size={14} />
      </label>

      {/* ---------- Entradas ---------- */}
      <div className="ports">
        <Port id="prompt" label="Prompt" kinds={GEN_INPUTS.prompt.accepts}>
          {promptConnected ? `${inputs.prompts.length} texto${inputs.prompts.length > 1 ? 's' : ''}` : 'opcional — ou escreva abaixo'}
        </Port>
        <Port id="first_frame" label="Primeiro quadro" kinds={['image']} hidden={!showFirst}>
          {inputs.firstFrame ? '✓ conectado' : 'imagem → vídeo'}
        </Port>
        <Port id="last_frame" label="Último quadro" kinds={['image']} hidden={!showLast}>
          {inputs.lastFrame ? '✓ conectado' : 'onde o vídeo termina'}
        </Port>
        <Port id="refs" label="Referências" kinds={refKinds.length ? [...refKinds] : ['image']} hidden={!refKinds.length}>
          {refKinds.map((k) => (
            <span key={k} className="count" style={{ color: KIND_COLOR[k] }}>
              {refsCount[k]}/{model.references[k]} {KIND_LABEL[k].toLowerCase().slice(0, 3)}
            </span>
          ))}
        </Port>
        <Port id="source" label="Vídeo base" kinds={['video']} hidden={!canSource}>
          {inputs.source ? '✓ conectado' : 'p/ editar ou estender'}
        </Port>
      </div>

      {inputs.refs.length > 0 && (
        <div className="refs-row nodrag nowheel">
          {inputs.refs.map((r) => {
            const k = refKind(r)
            refIndex[k]++
            return <RefThumb key={r.id} node={r} index={refIndex[k]} />
          })}
        </div>
      )}

      <textarea
        className="vm-textarea nodrag nowheel"
        rows={promptConnected ? 2 : 4}
        value={data.prompt}
        placeholder={
          promptConnected
            ? 'Texto adicional (opcional) — é somado aos prompts conectados'
            : inputs.refs.length
              ? 'Descreva a cena e cite as referências, ex.: "a pessoa da Imagem 1 dançando ao som do Áudio 1"'
              : 'Descreva o vídeo que você quer gerar…'
        }
        onChange={(e) => updateData(id, { prompt: e.target.value })}
      />

      {/* ---------- Parâmetros ---------- */}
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

      <div className="field">
        <span className="field__label">
          Duração <b>{p.duration}s</b>
          {model.fps ? <em> · {p.duration * model.fps} quadros</em> : null}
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
            min={b.min}
            max={b.max}
            step={1}
            value={p.duration}
            style={{ ['--pct' as string]: `${((p.duration - b.min) / (b.max - b.min || 1)) * 100}%` }}
            onChange={(e) => setParams({ duration: Number(e.target.value) })}
          />
        )}
      </div>

      {model.resolutions.length > 0 && (
        <div className="field">
          <span className="field__label">Resolução</span>
          <div className="seg nodrag">
            {model.resolutions.map((r) => (
              <button key={r} className={p.resolution === r ? 'on' : ''} onClick={() => setParams({ resolution: r })}>
                {r}
              </button>
            ))}
          </div>
        </div>
      )}

      {model.aspectRatios.length > 0 && (
        <div className="field">
          <span className="field__label">
            Proporção {inputs.firstFrame && <em>· segue o primeiro quadro</em>}
          </span>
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
        {model.audioOutput && (
          <button className={`toggle nodrag ${p.generateAudio ? 'on' : ''}`} onClick={() => setParams({ generateAudio: !p.generateAudio })}>
            {p.generateAudio ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {p.generateAudio ? 'Com áudio' : 'Sem áudio'}
          </button>
        )}
        {model.seed && (
          <div className="seed nodrag">
            <Dices size={14} />
            <input
              className="vm-input"
              type="number"
              placeholder="seed aleatória"
              value={p.seed ?? ''}
              onChange={(e) => setParams({ seed: e.target.value === '' ? undefined : Number(e.target.value), lockSeed: e.target.value !== '' })}
            />
            <button className={`icon-btn ${p.lockSeed ? 'on' : ''}`} title={p.lockSeed ? 'Seed travada (repete o resultado)' : 'Seed nova a cada geração'} onClick={() => setParams({ lockSeed: !p.lockSeed })}>
              {p.lockSeed ? <Lock size={13} /> : <Unlock size={13} />}
            </button>
          </div>
        )}
      </div>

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
            placeholder={'{ "alibaba": { "negative_prompt": "borrado, texto" } }'}
            value={p.extraJson ?? ''}
            onChange={(e) => setParams({ extraJson: e.target.value })}
          />
          {model.passthrough?.length ? <span className="hint">Aceitos: {model.passthrough.join(', ')}</span> : null}
        </div>
        <p className="hint">{model.description}</p>
      </details>

      {/* ---------- Execução ---------- */}
      {problems.length > 0 && !busy && (
        <div className="problems">
          <AlertTriangle size={13} /> {problems[0]}
        </div>
      )}

      <div className="run-bar">
        <div className="run-bar__info">
          <span className="cost" title="Estimativa com base no preço por segundo">
            ≈ {formatUsd(cost)}
          </span>
          {run.status === 'done' && run.cost != null && <span className="muted">custou {formatUsd(run.cost)}</span>}
        </div>
        {busy ? (
          <button
            className="btn btn--ghost nodrag"
            onClick={() => stopNode(id)}
            title="Só para de acompanhar aqui. A OpenRouter não permite cancelar: o vídeo continua sendo gerado e cobrado, e você pode retomar depois."
          >
            <Square size={13} /> Parar de acompanhar
          </button>
        ) : canResume ? (
          <div className="run-actions">
            <button className="btn btn--primary nodrag" onClick={() => resumeNode(id)} title="Busca o vídeo que já foi enviado. Não cobra de novo.">
              <RotateCcw size={14} /> Retomar
            </button>
            <button className="btn btn--ghost nodrag" disabled={problems.length > 0} onClick={() => requestRun([id])} title="Envia um vídeo novo (cobra de novo)">
              Gerar novo
            </button>
          </div>
        ) : (
          <button className="btn btn--primary nodrag" disabled={problems.length > 0} onClick={() => requestRun([id])}>
            <Play size={14} /> {data.result ? 'Gerar de novo' : 'Gerar'}
          </button>
        )}
      </div>

      {busy && (
        <div className="progress">
          <div className="progress__bar" style={{ width: run.progress != null ? `${run.progress}%` : undefined }} data-indeterminate={run.progress == null} />
          <div className="progress__text">
            <span>{run.detail ?? 'processando'}…{run.progress != null ? ` ${Math.round(run.progress)}%` : ''}</span>
            <span>{run.startedAt ? formatElapsed(now - run.startedAt) : ''}</span>
          </div>
        </div>
      )}

      {run.status === 'error' && run.error && <div className="error-box">{run.error}</div>}
      {run.status === 'detached' && (
        <div className="problems">
          <AlertTriangle size={13} /> Você parou de acompanhar, mas o vídeo continua sendo gerado (e cobrado) na OpenRouter. Clique em Retomar para buscá-lo sem pagar de novo.
        </div>
      )}

      {resultUrl && (
        <div className="result nodrag">
          <video src={resultUrl} controls loop playsInline />
          <div className="result__bar">
            <span className="muted">
              {data.result?.jobId.slice(0, 22)}… {run.finishedAt && run.startedAt ? `· ${formatElapsed(run.finishedAt - run.startedAt)}` : ''}
            </span>
            <a className="link-btn" href={resultUrl} download={`${(data.label || 'video').replace(/\s+/g, '-')}-${data.result?.jobId}.mp4`}>
              <Download size={12} /> baixar
            </a>
          </div>
        </div>
      )}

      <Handle type="source" position={Position.Right} id="out" className="vm-handle" style={{ ['--hc' as string]: KIND_COLOR.video }} />
    </NodeShell>
  )
}

function arStyle(a: string) {
  const [w, h] = a.split(':').map(Number)
  if (!w || !h) return {}
  const s = 12 / Math.max(w, h)
  return { width: `${w * s}px`, height: `${h * s}px` }
}
