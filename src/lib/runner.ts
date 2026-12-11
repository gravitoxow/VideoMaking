// Executa nós de geração: junta as entradas conectadas, monta o pedido para a
// OpenRouter, acompanha o job e salva o vídeo final.
import { nanoid } from 'nanoid'
import { blobToDataUrl, getMedia, putMedia } from './media'
import { durationBounds, type MediaKind } from './models'
import { OpenRouterClient, sleep, type ContentPart, type VideoRequest } from './openrouter'
import { getModel, useStore } from './store'
import type { AppNode, GenData, GenRun, MediaData, PromptData } from './types'

const running = new Map<string, Promise<void>>()
const cancelled = new Set<string>()

const POLL_MS = 4000
const MAX_WAIT_MS = 45 * 60 * 1000

function client() {
  const { apiKey, baseUrl } = useStore.getState()
  if (!apiKey) throw new Error('Adicione sua chave da OpenRouter nas configurações (ícone de chave no topo).')
  return new OpenRouterClient(apiKey, baseUrl)
}

function setRun(id: string, run: Partial<GenRun>) {
  useStore.getState().updateData<GenData>(id, (d) => ({ run: { ...d.run, ...run } }))
}

function node(id: string) {
  return useStore.getState().nodes.find((n) => n.id === id)
}

export interface GatheredInputs {
  prompts: { id: string; text: string }[]
  firstFrame?: AppNode
  lastFrame?: AppNode
  refs: AppNode[]
  source?: AppNode
}

export function gatherInputs(nodeId: string): GatheredInputs {
  const { nodes, edges } = useStore.getState()
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const incoming = edges.filter((e) => e.target === nodeId)
  const from = (h: string) =>
    incoming
      .filter((e) => e.targetHandle === h)
      .map((e) => byId.get(e.source))
      .filter((n): n is AppNode => !!n)
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
  return {
    prompts: from('prompt').map((n) => ({ id: n.id, text: ((n.data as PromptData).text ?? '').trim() })),
    firstFrame: from('first_frame')[0],
    lastFrame: from('last_frame')[0],
    refs: from('refs'),
    source: from('source')[0],
  }
}

export function refKind(n: AppNode): MediaKind {
  return n.type === 'generate' ? 'video' : (n.type as MediaKind)
}

/** Converte um nó de mídia (ou resultado de geração) numa URL que a API aceita. */
async function mediaUrl(n: AppNode): Promise<string> {
  if (n.type === 'generate') {
    const r = (n.data as GenData).result
    if (!r) throw new Error('Um nó de geração conectado ainda não tem vídeo.')
    if (r.signedUrl && (!r.expiresAt || r.expiresAt * 1000 > Date.now() + 60_000)) return r.signedUrl
    const m = await getMedia(r.mediaId)
    if (!m) throw new Error('Vídeo gerado não encontrado no armazenamento local.')
    return blobToDataUrl(m.blob)
  }
  const d = n.data as MediaData
  if (d.mode === 'url') {
    if (!d.url) throw new Error(`O nó "${d.label ?? n.type}" está sem URL.`)
    return d.url
  }
  if (!d.mediaId) throw new Error(`O nó "${d.label ?? n.type}" está sem arquivo.`)
  const m = await getMedia(d.mediaId)
  if (!m) throw new Error('Arquivo não encontrado no armazenamento local. Envie novamente.')
  return blobToDataUrl(m.blob)
}

function part(kind: MediaKind, url: string): ContentPart {
  return kind === 'image'
    ? { type: 'image_url', image_url: { url } }
    : kind === 'video'
      ? { type: 'video_url', video_url: { url } }
      : { type: 'audio_url', audio_url: { url } }
}

export function buildPromptText(nodeId: string): string {
  const n = node(nodeId)
  if (!n) return ''
  const inputs = gatherInputs(nodeId)
  const parts = inputs.prompts.map((p) => p.text).filter(Boolean)
  const inline = ((n.data as GenData).prompt ?? '').trim()
  if (inline) parts.push(inline)
  return parts.join('\n\n')
}

/** Problemas que impedem a execução (mostrados no nó antes de rodar). */
export function validate(nodeId: string): string[] {
  const n = node(nodeId)
  if (!n || n.type !== 'generate') return []
  const d = n.data as GenData
  const m = getModel(d.modelId)
  const inputs = gatherInputs(nodeId)
  const errs: string[] = []
  const prompt = buildPromptText(nodeId)
  if (!prompt && !inputs.firstFrame) errs.push('Escreva um prompt ou conecte um nó de Texto.')
  if (inputs.firstFrame && !m.frameImages.includes('first_frame')) errs.push(`${m.name} não aceita primeiro quadro.`)
  if (inputs.lastFrame && !m.frameImages.includes('last_frame')) errs.push(`${m.name} não aceita último quadro.`)
  const counts: Record<MediaKind, number> = { image: 0, video: 0, audio: 0 }
  for (const r of inputs.refs) counts[refKind(r)]++
  for (const k of ['image', 'video', 'audio'] as MediaKind[]) {
    const max = m.references[k] ?? 0
    if (counts[k] > max)
      errs.push(max === 0 ? `${m.name} não aceita referência de ${k === 'image' ? 'imagem' : k === 'video' ? 'vídeo' : 'áudio'}.` : `Máximo de ${max} referências de ${k === 'image' ? 'imagem' : k === 'video' ? 'vídeo' : 'áudio'}.`)
  }
  if (m.maxReferencesTotal && inputs.refs.length > m.maxReferencesTotal)
    errs.push(`Máximo de ${m.maxReferencesTotal} referências no total.`)
  if (d.params.task !== 'generate' && !inputs.source)
    errs.push(`Para ${d.params.task === 'edit' ? 'editar' : 'estender'}, conecte um vídeo gerado na entrada "Vídeo base".`)
  if (d.params.task !== 'generate' && !m.tasks.includes(d.params.task))
    errs.push(`${m.name} não suporta ${d.params.task}.`)
  if (d.params.extraJson?.trim()) {
    try {
      JSON.parse(d.params.extraJson)
    } catch {
      errs.push('O JSON de parâmetros extras é inválido.')
    }
  }
  return errs
}

export async function buildRequest(nodeId: string): Promise<VideoRequest> {
  const n = node(nodeId)!
  const d = n.data as GenData
  const m = getModel(d.modelId)
  const p = d.params
  const inputs = gatherInputs(nodeId)
  const b = durationBounds(m)

  const body: VideoRequest = { model: m.id }
  const prompt = buildPromptText(nodeId)
  if (prompt) body.prompt = prompt
  body.duration = Math.min(b.max, Math.max(b.min, p.duration))
  if (p.resolution) body.resolution = p.resolution
  if (p.aspectRatio && !inputs.firstFrame) body.aspect_ratio = p.aspectRatio
  if (p.quality) body.quality = p.quality
  if (m.audioOutput) body.generate_audio = p.generateAudio

  if (m.seed) {
    let seed = p.seed
    if (!p.lockSeed || seed == null) {
      seed = Math.floor(Math.random() * 2_147_483_647)
      useStore.getState().updateData<GenData>(nodeId, (dd) => ({ params: { ...dd.params, seed } }))
    }
    body.seed = seed
  }

  const frames: VideoRequest['frame_images'] = []
  if (inputs.firstFrame) frames.push({ ...part('image', await mediaUrl(inputs.firstFrame)), frame_type: 'first_frame' })
  if (inputs.lastFrame) frames.push({ ...part('image', await mediaUrl(inputs.lastFrame)), frame_type: 'last_frame' })
  if (frames.length) body.frame_images = frames

  if (inputs.refs.length) {
    body.input_references = await Promise.all(inputs.refs.map(async (r) => part(refKind(r), await mediaUrl(r))))
  }

  if (p.task !== 'generate' && inputs.source?.type === 'generate') {
    const src = (inputs.source.data as GenData).result
    if (src?.jobId) {
      body.previous_job_id = src.jobId
      body.task = p.task
    }
  }

  const approxMb = JSON.stringify(body).length / 1024 / 1024
  if (approxMb > 40) {
    useStore
      .getState()
      .toast(`O pedido tem ~${approxMb.toFixed(0)} MB de arquivos embutidos. Se falhar, use o modo URL nos nós de vídeo/áudio grandes.`, 'info')
  }

  if (p.extraJson?.trim()) {
    const extra = JSON.parse(p.extraJson)
    body.provider = { options: extra }
  }
  return body
}

/** Roda o nó (e, antes, os nós de geração dos quais ele depende e que ainda não têm vídeo). */
export function runNode(nodeId: string): Promise<void> {
  const existing = running.get(nodeId)
  if (existing) return existing
  const p = doRun(nodeId).finally(() => running.delete(nodeId))
  running.set(nodeId, p)
  return p
}

async function doRun(nodeId: string) {
  const { toast } = useStore.getState()
  cancelled.delete(nodeId)
  try {
    // dependências
    const inputs = gatherInputs(nodeId)
    const deps = [inputs.firstFrame, inputs.lastFrame, inputs.source, ...inputs.refs].filter(
      (n): n is AppNode => !!n && n.type === 'generate' && (!(n.data as GenData).result || running.has(n.id)),
    )
    if (deps.length) {
      setRun(nodeId, { status: 'running', detail: 'aguardando nós anteriores', error: undefined, progress: undefined })
      await Promise.all(deps.map((dn) => runNode(dn.id)))
      for (const dn of deps) if (!(node(dn.id)?.data as GenData | undefined)?.result) throw new Error('Um nó anterior falhou.')
    }

    const errs = validate(nodeId)
    if (errs.length) throw new Error(errs[0])

    const api = client()
    setRun(nodeId, { status: 'running', detail: 'preparando arquivos', error: undefined, progress: undefined, startedAt: Date.now(), finishedAt: undefined, jobId: undefined, cost: undefined })
    const body = await buildRequest(nodeId)
    setRun(nodeId, { detail: 'enviando' })
    const job = await api.submit(body)
    setRun(nodeId, { jobId: job.id, detail: 'na fila' })
    await follow(nodeId, job.id)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    setRun(nodeId, { status: 'error', error: msg, detail: undefined, finishedAt: Date.now() })
    toast(msg, 'error')
  }
}

const DETAIL_PT: Record<string, string> = {
  submitting: 'enviando',
  queued_at_provider: 'na fila do provedor',
  generating: 'gerando',
  finalizing: 'finalizando',
}

async function follow(nodeId: string, jobId: string) {
  const api = client()
  const started = Date.now()
  let failures = 0
  while (true) {
    if (cancelled.has(nodeId)) {
      setRun(nodeId, { status: 'idle', detail: undefined })
      return
    }
    if (Date.now() - started > MAX_WAIT_MS) throw new Error('Tempo esgotado esperando o vídeo. O job pode ainda terminar na OpenRouter.')
    let job
    try {
      job = await api.poll(jobId)
      failures = 0
    } catch (e) {
      if (++failures > 5) throw e
      await sleep(POLL_MS * failures)
      continue
    }
    if (job.status === 'completed') {
      setRun(nodeId, { detail: 'baixando vídeo', progress: 100 })
      const blob = await api.download(jobId, 0)
      const mediaId = await putMedia(blob, `${jobId}.mp4`)
      const d = node(nodeId)?.data as GenData | undefined
      const signedUrl = job.urls?.[0]
      const result = { mediaId, jobId, signedUrl, expiresAt: job.expires_at }
      useStore.getState().updateData<GenData>(nodeId, (dd) => ({
        result,
        run: { ...dd.run, status: 'done', detail: undefined, progress: undefined, finishedAt: Date.now(), cost: job.usage?.cost },
      }))
      if (d) {
        useStore.getState().addHistory({
          id: nanoid(8),
          nodeId,
          jobId,
          mediaId,
          modelId: d.modelId,
          prompt: buildPromptText(nodeId),
          params: d.params,
          cost: job.usage?.cost,
          createdAt: Date.now(),
          signedUrl,
          expiresAt: job.expires_at,
        })
      }
      useStore.getState().toast('Vídeo pronto! 🎬', 'success')
      return
    }
    if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'expired') {
      throw new Error(job.error || `O job terminou com status "${job.status}".`)
    }
    setRun(nodeId, {
      detail: job.status_detail ? DETAIL_PT[job.status_detail] ?? job.status_detail : job.status === 'pending' ? 'na fila' : 'gerando',
      progress: job.progress,
    })
    await sleep(POLL_MS)
  }
}

/** Para de acompanhar (a OpenRouter não oferece cancelamento; o job pode continuar lá). */
export function stopNode(nodeId: string) {
  cancelled.add(nodeId)
  setRun(nodeId, { status: 'idle', detail: undefined })
}

/** Ao abrir o app, retoma jobs que estavam em andamento. */
export function resumeAll() {
  for (const n of useStore.getState().nodes) {
    if (n.type !== 'generate') continue
    const d = n.data as GenData
    if (d.run.status === 'running') {
      if (d.run.jobId) {
        const p = follow(n.id, d.run.jobId).catch((e) => {
          setRun(n.id, { status: 'error', error: e instanceof Error ? e.message : String(e), detail: undefined })
        })
        running.set(n.id, p.finally(() => running.delete(n.id)))
      } else setRun(n.id, { status: 'idle', detail: undefined })
    }
  }
}

/** Roda todos os nós de geração (em ordem de dependência, em paralelo quando possível). */
export async function runAll(onlyMissing = false) {
  const gens = useStore.getState().nodes.filter((n) => n.type === 'generate')
  const targets = onlyMissing ? gens.filter((n) => !(n.data as GenData).result) : gens
  if (!targets.length) {
    useStore.getState().toast('Nenhum nó de geração para executar.', 'info')
    return
  }
  // ordem topológica: quem alimenta os outros começa primeiro
  const { edges } = useStore.getState()
  const ids = new Set(targets.map((n) => n.id))
  const ordered: string[] = []
  const visit = (id: string, seen: Set<string>) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const e of edges) if (e.target === id && ids.has(e.source)) visit(e.source, seen)
    if (!ordered.includes(id)) ordered.push(id)
  }
  for (const t of targets) visit(t.id, new Set())
  await Promise.all(ordered.map((id) => runNode(id)))
}

export function isRunning(nodeId: string) {
  return running.has(nodeId)
}
