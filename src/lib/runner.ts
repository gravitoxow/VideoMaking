// Executa nós de geração: junta as entradas conectadas, monta o pedido para a
// OpenRouter, acompanha o job e salva o vídeo final.
import { nanoid } from 'nanoid'
import { formatUsd } from './hooks'
import { checkSpend, commitSpend, getBalance, getSpend, releaseSpend, reserveSpend, settleSpend, uncertainSpend } from './localApi'
import { blobToDataUrl, getMedia, putMedia } from './media'
import { citeRef, estimateCost, nearestDuration, takesSource, type MediaKind, type VideoModelSpec } from './models'
import { OpenRouterClient, OpenRouterError, sleep, type ContentPart, type VideoRequest } from './openrouter'
import { getModel, useStore } from './store'
import type { AppNode, GenData, GenRun, MediaData, PromptData } from './types'

const running = new Map<string, Promise<void>>()
/**
 * Cada acompanhamento (follow) recebe um número. "Parar" e "Retomar" trocam o número, e um acompanhamento antigo
 * que ainda estava esperando desiste sozinho. Antes, Parar + Retomar rápido deixava dois laços vivos, que baixavam
 * o mesmo vídeo duas vezes (duas cópias no armazenamento e na galeria).
 */
const followToken = new Map<string, number>()
const nextToken = (id: string) => {
  const t = (followToken.get(id) ?? 0) + 1
  followToken.set(id, t)
  return t
}

/** Falha definitiva do job na OpenRouter (não adianta retomar). */
class JobFailed extends Error {}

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
    if (r.signedUrl && r.expiresAt && r.expiresAt * 1000 > Date.now() + 60_000) return r.signedUrl
    // A OpenRouter só aceita vídeo por link. O link vence: consultar o job de novo é grátis e devolve um novo.
    const job = await client()
      .poll(r.jobId)
      .catch(() => null)
    const url = job?.urls?.[0]
    if (!url) throw new Error('A OpenRouter não guarda mais este vídeo, então ele não pode ser usado como referência. Gere-o de novo ou use um link https.')
    useStore.getState().updateData<GenData>(n.id, (d) => ({ result: d.result && { ...d.result, signedUrl: url, expiresAt: job.expires_at } }))
    return url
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

/** Vídeo do computador não serve de entrada: a OpenRouter só aceita link https. */
const isLocalVideo = (n: AppNode) => n.type === 'video' && !/^https:/i.test((n.data as MediaData).mode === 'url' ? ((n.data as MediaData).url ?? '') : '')

/** Este pedido transforma o vídeo ligado em "Vídeo base"? */
const usesSource = (m: VideoModelSpec, d: GenData) => d.params.task !== 'generate' || !!m.requires?.includes('video')

/**
 * HappyWan continua um job anterior dele mesmo pelo id. Nos outros casos (outro modelo, vídeo por link) o
 * vídeo vai como entrada: a OpenRouter exige que previous_job_id seja do mesmo modelo.
 */
function continuesJob(m: VideoModelSpec, source?: AppNode): string | null {
  if (source?.type !== 'generate' || !m.id.startsWith('alibaba/happywan')) return null
  const d = source.data as GenData
  return d.result && (d.result.modelId ?? d.modelId) === m.id ? d.result.jobId : null
}

/** Ligações que o modelo escolhido não aceita, e o que dá para fazer com cada uma. */
export function misfits(nodeId: string): { id: string; to: 'refs' | null }[] {
  const d = node(nodeId)?.data as GenData | undefined
  if (!d) return []
  const m = getModel(d.modelId)
  const { edges } = useStore.getState()
  return edges
    .filter((e) => e.target === nodeId)
    .flatMap((e) => {
      const src = node(e.source)
      const h = e.targetHandle
      if (!src) return []
      if ((h === 'first_frame' || h === 'last_frame') && !m.frameImages.includes(h)) return [{ id: e.id, to: (m.references.image ?? 0) > 0 ? ('refs' as const) : null }]
      if (h === 'refs' && !(m.references[refKind(src)] ?? 0)) return [{ id: e.id, to: null }]
      if (h === 'source' && !takesSource(m)) return [{ id: e.id, to: (m.references.video ?? 0) > 0 ? ('refs' as const) : null }]
      return []
    })
}

/** Passa para "Referências" o que couber e desliga o resto (dá para desfazer). */
export function fixInputs(nodeId: string) {
  const list = new Map(misfits(nodeId).map((x) => [x.id, x.to]))
  if (!list.size) return
  const st = useStore.getState()
  st.mark()
  const taken = new Set(st.edges.filter((e) => e.target === nodeId && e.targetHandle === 'refs').map((e) => e.source))
  const edges = st.edges.flatMap((e) => {
    if (!list.has(e.id)) return [e]
    if (!list.get(e.id) || taken.has(e.source)) return []
    taken.add(e.source)
    return [{ ...e, targetHandle: 'refs' }]
  })
  useStore.setState({ edges })
}

/** Problemas que impedem a execução (mostrados no nó antes de rodar). */
export function validate(nodeId: string): string[] {
  const n = node(nodeId)
  if (!n || n.type !== 'generate') return []
  const d = n.data as GenData
  const m = getModel(d.modelId)
  const inputs = gatherInputs(nodeId)
  const errs: string[] = []
  if (m.missing)
    return [
      useStore.getState().syncedAt
        ? `O modelo ${d.modelId} não está mais no catálogo da OpenRouter. Escolha outro.`
        : `Ainda não carreguei os dados do modelo ${d.modelId}. Confira a internet ou escolha outro.`,
    ]
  const prompt = buildPromptText(nodeId)
  const requires = m.requires ?? []
  const promptOptional = !!inputs.firstFrame || (requires.length > 0 && !requires.includes('text'))
  if (!prompt && !promptOptional) errs.push('Escreva um prompt ou conecte um nó de Texto.')
  const asRef = (m.references.image ?? 0) > 0 ? ` Ligue a imagem em "Referências" e cite no prompt como ${citeRef(m, 'image', 1)}.` : ''
  if (inputs.firstFrame && !m.frameImages.includes('first_frame')) errs.push(`${m.name} não aceita primeiro quadro.${asRef}`)
  if (inputs.lastFrame && !m.frameImages.includes('last_frame')) errs.push(`${m.name} não aceita último quadro.${asRef}`)
  const counts: Record<MediaKind, number> = { image: 0, video: 0, audio: 0 }
  for (const r of inputs.refs) counts[refKind(r)]++
  for (const k of ['image', 'video', 'audio'] as MediaKind[]) {
    const max = m.references[k] ?? 0
    if (counts[k] > max)
      errs.push(max === 0 ? `${m.name} não aceita referência de ${k === 'image' ? 'imagem' : k === 'video' ? 'vídeo' : 'áudio'}.` : `Máximo de ${max} referências de ${k === 'image' ? 'imagem' : k === 'video' ? 'vídeo' : 'áudio'}.`)
  }
  if (requires.includes('audio') && !counts.audio) errs.push(`${m.name} precisa de um áudio com a fala em "Referências".`)
  // os avatares da HeyGen falam a partir de uma foto ou de um vídeo da pessoa
  if (requires.includes('audio') && !counts.image && !counts.video) errs.push(`${m.name} precisa de uma foto${m.references.video ? ' ou vídeo' : ''} da pessoa em "Referências".`)
  else if (requires.includes('image') && !counts.image && !inputs.firstFrame)
    errs.push(m.frameImages.includes('first_frame') ? `${m.name} precisa de uma imagem em "Primeiro quadro".` : `${m.name} precisa de uma imagem em "Referências".`)
  const localVideo = [...inputs.refs, ...(inputs.source ? [inputs.source] : [])].find(isLocalVideo)
  if (localVideo)
    errs.push(`A OpenRouter só aceita vídeo de entrada por link https. No nó "${localVideo.data.label ?? 'Vídeo'}", troque o arquivo do computador por um link.`)
  if ((inputs.firstFrame || inputs.lastFrame) && inputs.refs.length)
    errs.push(`${m.name} ignora as referências quando há primeiro ou último quadro. Desligue o quadro, ou ligue a imagem em "Referências" e escreva "Use ${citeRef(m, 'image', 1)} as the opening frame".`)
  if (m.maxReferencesTotal && inputs.refs.length > m.maxReferencesTotal)
    errs.push(`Máximo de ${m.maxReferencesTotal} referências no total.`)
  if (m.maxInputVideoSeconds && counts.video > 0) {
    const sent = inputVideoSeconds(nodeId, m)
    if (sent.known > m.maxInputVideoSeconds)
      errs.push(`${m.name} aceita no máximo ${m.maxInputVideoSeconds}s de vídeo de referência por pedido (conectados: ${Math.round(sent.known)}s).`)
  }
  if (usesSource(m, d) && !inputs.source)
    errs.push(`Para ${m.upscale ? 'ampliar' : d.params.task === 'extend' ? 'estender' : 'editar'}, conecte um vídeo na entrada "Vídeo base".`)
  if (!usesSource(m, d) && inputs.source && takesSource(m)) errs.push('Há um vídeo em "Vídeo base", mas o modo está em Gerar. Escolha Editar ou Estender, ou desligue o vídeo.')
  if (inputs.source && !takesSource(m)) errs.push(`${m.name} não edita nem estende vídeos.`)
  if (!m.tasks.includes(d.params.task)) errs.push(`${m.name} não suporta ${d.params.task === 'edit' ? 'editar' : d.params.task === 'extend' ? 'estender' : 'gerar do zero'}.`)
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

  const body: VideoRequest = { model: m.id }
  const prompt = buildPromptText(nodeId)
  if (prompt) body.prompt = prompt
  if (!m.lengthFrom) body.duration = nearestDuration(m, p.duration)
  if (p.resolution) body.resolution = p.resolution
  if (p.aspectRatio && !inputs.firstFrame) body.aspect_ratio = p.aspectRatio
  if (m.upscale) body.upscale_factor = p.upscaleFactor
  if (m.creativity?.length) body.creativity = p.creativity
  if (p.quality) body.quality = p.quality
  // modelos com áudio sempre ligado (Muse Video 2) recusam o campo generate_audio
  if (m.audioOutput && !m.audioAlways) body.generate_audio = p.generateAudio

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

  if (usesSource(m, d) && inputs.source) {
    const previous = continuesJob(m, inputs.source)
    if (previous) body.previous_job_id = previous
    else body.input_references = [part('video', await mediaUrl(inputs.source)), ...(body.input_references ?? [])]
    if (p.task !== 'generate') body.task = p.task
    // a xAI devolve o vídeo com o formato do original e recusa estes campos
    if (m.id.startsWith('x-ai/') && p.task !== 'generate') {
      delete body.resolution
      delete body.aspect_ratio
      delete body.seed
      delete body.generate_audio
      if (p.task === 'edit') delete body.duration
      else body.duration = Math.min(10, Math.max(2, body.duration ?? 6))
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
  return track(nodeId, doRun(nodeId))
}

/** Registra a execução do nó; ao terminar, só limpa se ainda for a execução atual (não apaga a de um Retomar mais novo). */
function track(nodeId: string, p: Promise<void>): Promise<void> {
  const wrapped: Promise<void> = p.finally(() => {
    if (running.get(nodeId) === wrapped) running.delete(nodeId)
  })
  running.set(nodeId, wrapped)
  return wrapped
}

async function doRun(nodeId: string) {
  // "Parar" troca o número: se isso acontecer antes do envio, nada é enviado nem cobrado
  const token = nextToken(nodeId)
  const stopped = () => followToken.get(nodeId) !== token
  let submitting = false
  try {
    // dependências
    const inputs = gatherInputs(nodeId)
    const deps = [inputs.firstFrame, inputs.lastFrame, inputs.source, ...inputs.refs].filter(
      (n): n is AppNode => !!n && n.type === 'generate' && (!(n.data as GenData).result || running.has(n.id)),
    )
    if (deps.length) {
      setRun(nodeId, { status: 'running', detail: 'aguardando nós anteriores', error: undefined, progress: undefined })
      await Promise.all(deps.map((dn) => runNode(dn.id)))
      if (stopped()) return
      for (const dn of deps) if (!(node(dn.id)?.data as GenData | undefined)?.result) throw new Error('Um nó anterior falhou.')
    }

    const errs = validate(nodeId)
    if (errs.length) throw new Error(errs[0])

    const api = client()
    setRun(nodeId, { status: 'running', detail: 'preparando arquivos', error: undefined, progress: undefined, startedAt: Date.now(), finishedAt: undefined, jobId: undefined, cost: undefined, recoverable: false })
    const body = await buildRequest(nodeId)
    if (stopped()) return
    const est = estimateNode(nodeId)
    // o valor entra no controle de gastos ANTES do envio (mesma trava da CLI, do Claude e do Estúdio)
    const res = await reserveSpend(est, body.model)
    if (!res.ok) throw new Error(res.error)
    if (stopped()) {
      void releaseSpend(res.id)
      return
    }
    setRun(nodeId, { detail: 'enviando' })
    // ponto único de cobrança: um clique = um envio. Nunca é repetido automaticamente.
    let job
    submitting = true
    try {
      job = await api.submit(body)
    } catch (e) {
      // erro da OpenRouter = nada foi criado (devolve a reserva); conexão caiu = pode ter sido criado (continua contando)
      if (e instanceof OpenRouterError) void releaseSpend(res.id)
      else void uncertainSpend(res.id, e instanceof Error ? e.message : String(e))
      throw e
    }
    void commitSpend(res.id, job.id)
    if (stopped()) {
      // clicou em Parar durante o envio: o job já existe (e é cobrado), então guarda para Retomar ou Descartar
      setRun(nodeId, { status: 'detached', jobId: job.id, detail: undefined, progress: undefined })
      return
    }
    setRun(nodeId, { jobId: job.id, detail: 'na fila' })
    await follow(nodeId, job.id)
  } catch (e) {
    if (stopped() && !submitting) return // parado antes do envio: nada foi cobrado, não há o que avisar
    failRun(nodeId, e)
  }
}

function failRun(nodeId: string, e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  const run = (node(nodeId)?.data as GenData | undefined)?.run
  const jobId = run?.jobId
  const lostDuringSubmit = !jobId && run?.detail === 'enviando' && e instanceof TypeError
  // se já existe job e o erro não foi uma falha definitiva dele, dá para retomar sem pagar de novo
  const recoverable = !!jobId && !(e instanceof JobFailed)
  setRun(nodeId, {
    status: 'error',
    error: recoverable
      ? `${msg} — o vídeo pode ter continuado na OpenRouter. Use "Retomar" (não cobra de novo).`
      : lostDuringSubmit
        ? `${msg} — a conexão caiu durante o envio. Confira em openrouter.ai/activity se o vídeo foi criado antes de gerar de novo.`
        : msg,
    detail: undefined,
    finishedAt: Date.now(),
    recoverable,
  })
  useStore.getState().toast(msg, 'error')
}

/**
 * Segundos de vídeo que o nó vai ENVIAR (vídeo base de editar/estender e referências de vídeo).
 * known = soma do que tem duração conhecida; total = known + o pior caso dos vídeos sem duração lida ainda.
 */
export function inputVideoSeconds(nodeId: string, m = getModel((node(nodeId)?.data as GenData | undefined)?.modelId ?? '')) {
  const d = node(nodeId)?.data as GenData | undefined
  if (!d) return { known: 0, total: 0 }
  const inputs = gatherInputs(nodeId)
  const videos = inputs.refs.filter((r) => refKind(r) === 'video')
  if (usesSource(m, d) && inputs.source && !videos.includes(inputs.source)) videos.push(inputs.source)
  let known = 0
  let unknown = 0
  for (const v of videos) {
    const secs = mediaSeconds(v)
    if (secs && secs > 0) known += secs
    else unknown++
  }
  // sem a duração, conta o máximo que o modelo aceita (nunca subestimar); sem máximo, 10 s por vídeo
  const worst = m.maxInputVideoSeconds ? Math.max(0, m.maxInputVideoSeconds - known) : unknown * 10
  return { known, total: known + (unknown ? worst : 0) }
}

/** Duração de um nó de mídia ou de geração. undefined = ainda não lida. */
function mediaSeconds(n: AppNode): number | undefined {
  if (n.type !== 'generate') return (n.data as MediaData).duration
  const d = n.data as GenData
  return getModel(d.modelId).lengthFrom ? undefined : d.params.duration
}

/** Segundos que o nó vai gerar. null = depende de um áudio ou vídeo cuja duração ainda não se sabe. */
export function outputSeconds(nodeId: string, m: VideoModelSpec): number | null {
  const d = node(nodeId)!.data as GenData
  const inputs = gatherInputs(nodeId)
  if (m.lengthFrom === 'audio') {
    const audios = inputs.refs.filter((r) => r.type === 'audio').map((r) => (r.data as MediaData).duration)
    return audios.length && audios.every((s) => s) ? audios.reduce<number>((a, s) => a + s!, 0) : null
  }
  if (m.lengthFrom === 'video') return (inputs.source && mediaSeconds(inputs.source)) || null
  const own = nearestDuration(m, d.params.duration)
  if (!m.id.startsWith('x-ai/') || d.params.task === 'generate') return own
  // na xAI, editar mantém a duração do original e estender devolve o original mais o trecho novo
  const base = inputs.source && mediaSeconds(inputs.source)
  if (!base) return null
  return d.params.task === 'edit' ? base : base + own
}

export function estimateNode(nodeId: string): number | null {
  const d = node(nodeId)?.data as GenData | undefined
  if (!d) return null
  const m = getModel(d.modelId)
  const seconds = outputSeconds(nodeId, m)
  if (seconds == null) return null
  const inputs = gatherInputs(nodeId)
  const images = inputs.refs.filter((r) => r.type === 'image').length + (inputs.firstFrame ? 1 : 0) + (inputs.lastFrame ? 1 : 0)
  return estimateCost(m, d.params.resolution, seconds, inputVideoSeconds(nodeId, m).total, { audio: d.params.generateAudio, references: inputs.refs.length > 0, images })
}

/** Retoma o acompanhamento de um job já enviado (não cria um novo, não cobra de novo). */
export function resumeNode(nodeId: string) {
  const jobId = (node(nodeId)?.data as GenData | undefined)?.run.jobId
  if (!jobId || running.has(nodeId)) return
  setRun(nodeId, { status: 'running', detail: 'verificando', error: undefined, recoverable: false })
  track(
    nodeId,
    follow(nodeId, jobId).catch((e) => failRun(nodeId, e)),
  )
}

/**
 * Pedido de execução vindo do usuário: monta o plano (inclui nós anteriores sem vídeo),
 * mostra o custo total, confere limites e só então envia.
 */
export async function requestRun(ids: string[]) {
  const st = useStore.getState()
  const { nodes, edges } = st
  const plan: string[] = []
  const visit = (id: string) => {
    if (plan.includes(id)) return
    for (const e of edges) {
      if (e.target !== id) continue
      const src = nodes.find((n) => n.id === e.source)
      if (src?.type === 'generate' && !(src.data as GenData).result && !running.has(src.id)) visit(src.id)
    }
    plan.push(id)
  }
  for (const id of ids) if (!running.has(id)) visit(id)
  if (!plan.length) return

  if (!st.apiKey) {
    st.toast('Adicione sua chave da OpenRouter nas configurações (ícone de chave no topo).', 'error')
    st.setSettingsOpen(true)
    return
  }
  for (const id of plan) {
    const errs = validate(id)
    if (errs.length) {
      const label = (node(id)?.data as GenData | undefined)?.label || 'Gerar vídeo'
      st.toast(`${label}: ${errs[0]}`, 'error')
      return
    }
  }

  const costs = plan.map((id) => estimateNode(id))
  const unknown = costs.some((c) => c == null)
  const total = costs.reduce<number>((a, c) => a + (c ?? 0), 0)
  const blocked = await checkSpend(unknown ? null : total, plan.length)
  if (blocked) {
    st.toast(blocked, 'error')
    return
  }
  const balance = await getBalance()
  if (balance?.usd != null && !unknown && balance.usd < total) {
    st.toast(`Saldo insuficiente na OpenRouter: ${balance.source === 'key' ? 'a chave ainda pode gastar' : 'restam'} ${formatUsd(balance.usd)} e o pedido custa ~${formatUsd(total)}. Nada foi enviado.`, 'error')
    return
  }
  const spend = await getSpend()
  const notes: string[] = []
  if (plan.length > ids.length) notes.push('Inclui nós anteriores que ainda não têm vídeo (eles alimentam o que você pediu).')
  if (plan.some((id) => (node(id)?.data as GenData | undefined)?.result)) notes.push('Alguns nós já têm vídeo: gerar de novo cobra outra vez.')
  if (unknown) notes.push('Não dá para calcular o preço de algum vídeo; o total pode ser maior.')
  const planned = plan.map((id) => ({ m: getModel((node(id)!.data as GenData).modelId), refs: gatherInputs(id).refs }))
  if (planned.some(({ m }) => m.priceApprox)) notes.push('A OpenRouter cobra algum destes modelos por tokens: o valor é aproximado, com 10% de folga.')
  const unsure = planned.find(({ m, refs }) => m.refsUnconfirmed && refs.some((r) => r.type === 'image'))
  if (unsure) notes.push(`A OpenRouter não confirma que ${unsure.m.name} usa imagens de referência. Ele pode ignorar as suas.`)

  const ok = await st.ask({
    title: plan.length > 1 ? `Gerar ${plan.length} vídeos?` : 'Gerar este vídeo?',
    lines: plan.map((id, i) => {
      const d = (node(id)?.data ?? defaultLineData) as GenData
      const m = getModel(d.modelId)
      return {
        label: d.label || 'Gerar vídeo',
        detail: `${[m.name, m.lengthFrom ? '' : `${d.params.duration}s`, d.params.resolution].filter(Boolean).join(' · ')}${d.params.task !== 'generate' ? ` · ${d.params.task === 'extend' ? 'estender' : 'editar'}` : ''}`,
        cost: costs[i] == null ? '?' : formatUsd(costs[i]),
      }
    }),
    total: `${unknown ? '≥ ' : '≈ '}${formatUsd(total)}`,
    notes,
    budget: spend ? { today: spend.today, daily: spend.daily, total: unknown ? null : total } : undefined,
    confirmLabel: plan.length > 1 ? `Gerar ${plan.length} vídeos` : 'Gerar',
  })
  if (!ok) return

  // garante que os anteriores comecem primeiro
  await Promise.all(plan.map((id) => runNode(id)))
}

const defaultLineData = { label: 'Gerar vídeo', modelId: '', params: { duration: 0, task: 'generate' } }

const DETAIL_PT: Record<string, string> = {
  submitting: 'enviando',
  queued_at_provider: 'na fila do provedor',
  generating: 'gerando',
  finalizing: 'finalizando',
}

async function follow(nodeId: string, jobId: string) {
  const token = nextToken(nodeId)
  try {
    await followLoop(nodeId, jobId, token)
  } catch (e) {
    if (followToken.get(nodeId) !== token) return // alguém clicou Parar/Retomar: este erro não vale mais
    throw e
  }
}

async function followLoop(nodeId: string, jobId: string, token: number) {
  const api = client()
  const stale = () => followToken.get(nodeId) !== token
  // guarda o que precisamos para salvar o vídeo mesmo se o nó for apagado enquanto ele é gerado (o vídeo já foi pago)
  const d0 = node(nodeId)?.data as GenData | undefined
  const meta = { modelId: d0?.modelId ?? '', prompt: buildPromptText(nodeId), params: d0?.params }
  const started = Date.now()
  let failures = 0
  while (true) {
    if (stale()) return
    if (Date.now() - started > MAX_WAIT_MS) throw new Error('Tempo esgotado esperando o vídeo')
    let job
    try {
      job = await api.poll(jobId)
      failures = 0
    } catch (e) {
      if (++failures > 5) throw e
      await sleep(POLL_MS * failures)
      continue
    }
    if (stale()) return
    if (job.status === 'completed') {
      setRun(nodeId, { detail: 'baixando vídeo', progress: 100 })
      const blob = await api.download(jobId, 0)
      if (stale()) return
      const mediaId = await putMedia(blob, `${jobId}.mp4`)
      const d = node(nodeId)?.data as GenData | undefined
      const signedUrl = job.urls?.[0]
      const result = { mediaId, jobId, modelId: meta.modelId, signedUrl, expiresAt: job.expires_at }
      const cost = job.usage?.cost
      void settleSpend(jobId, cost)
      if (d) {
        useStore.getState().updateData<GenData>(nodeId, (dd) => ({
          result,
          run: { ...dd.run, status: 'done', detail: undefined, progress: undefined, finishedAt: Date.now(), cost },
        }))
      }
      const params = d?.params ?? meta.params
      if (params) {
        useStore.getState().addHistory({
          id: nanoid(8),
          nodeId,
          jobId,
          mediaId,
          modelId: d?.modelId ?? meta.modelId,
          prompt: d ? buildPromptText(nodeId) : meta.prompt,
          params,
          cost,
          createdAt: Date.now(),
          signedUrl,
          expiresAt: job.expires_at,
        })
      }
      useStore.getState().toast(d ? 'Vídeo pronto! 🎬' : 'Vídeo pronto! O nó tinha sido apagado, então ele foi salvo só na Galeria. 🎬', 'success')
      return
    }
    if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'expired') {
      throw new JobFailed(job.error || `O job terminou com status "${job.status}".`)
    }
    setRun(nodeId, {
      detail: job.status_detail ? DETAIL_PT[job.status_detail] ?? job.status_detail : job.status === 'pending' ? 'na fila' : 'gerando',
      progress: job.progress,
    })
    await sleep(POLL_MS)
  }
}

/**
 * Para de acompanhar. Antes do envio, isso cancela de verdade (nada é enviado nem cobrado).
 * Depois do envio, a OpenRouter não tem cancelamento: o job continua lá e é cobrado.
 * Por isso guardamos o job_id e o nó oferece "Retomar" (sem custo) em vez de gerar outro.
 */
export function stopNode(nodeId: string) {
  nextToken(nodeId) // o acompanhamento atual desiste na próxima checagem
  running.delete(nodeId)
  const jobId = (node(nodeId)?.data as GenData | undefined)?.run.jobId
  setRun(nodeId, { status: jobId ? 'detached' : 'idle', detail: undefined, progress: undefined })
}

/** true quando o nó tem um vídeo pendente ou um aviso que dá para descartar. */
export function canDiscard(run: GenRun) {
  if (run.status === 'running') return !!run.jobId // durante o envio, espere ele terminar
  return run.status === 'detached' || run.status === 'error'
}

/**
 * Descarta o vídeo pendente do nó (ou o aviso de erro): para de acompanhar, esquece o job e o nó volta
 * ao normal. Não envia nada e nunca gera de novo. A OpenRouter não permite cancelar um job já enviado,
 * então antes olhamos (de graça) como ele está: se já ficou pronto (e pago), oferecemos buscar.
 */
export async function discardNode(nodeId: string) {
  const st = useStore.getState()
  const d = node(nodeId)?.data as GenData | undefined
  if (!d || !canDiscard(d.run)) return
  const jobId = d.run.jobId
  if (jobId) {
    let status: string | null = null
    try {
      status = (await client().poll(jobId)).status
    } catch {
      status = null // sem chave ou sem conexão: pergunta do jeito genérico
    }
    if (status === 'completed') {
      const discard = await st.dialog({
        title: 'Esse vídeo já ficou pronto',
        message:
          'A OpenRouter já terminou este vídeo (e ele já foi cobrado). Buscar agora não cobra de novo. Se descartar, ele não aparece neste nó.',
        confirmLabel: 'Descartar mesmo assim',
        cancelLabel: 'Buscar o vídeo',
        danger: true,
      })
      if (!discard) {
        resumeNode(nodeId)
        return
      }
    } else if (status !== 'failed' && status !== 'cancelled' && status !== 'expired') {
      const where = status === 'pending' ? 'na fila' : status === 'in_progress' ? 'sendo gerado' : null
      const ok = await st.dialog({
        title: 'Descartar o vídeo pendente?',
        message: `${where ? `O vídeo ainda está ${where} na OpenRouter.` : 'Não consegui ver agora como este vídeo está na OpenRouter.'} Ela não permite cancelar um vídeo já enviado: ele pode terminar e ser cobrado mesmo assim. Descartando, o app só para de esperar por ele e limpa o nó; nada novo é enviado. Job ${jobId} (dá para conferir em openrouter.ai/activity).`,
        confirmLabel: 'Descartar',
        cancelLabel: 'Manter',
        danger: true,
      })
      if (!ok) return
    }
  }
  // enquanto a pergunta estava aberta, o vídeo pode ter ficado pronto ou outra geração pode ter começado
  const cur = node(nodeId)?.data as GenData | undefined
  if (!cur || cur.run.jobId !== jobId || !canDiscard(cur.run)) return
  nextToken(nodeId) // um acompanhamento em andamento desiste sozinho
  running.delete(nodeId)
  st.updateData<GenData>(nodeId, (dd) => ({ run: { status: dd.result ? 'done' : 'idle' } }))
  st.toast(jobId ? 'Vídeo pendente descartado. Nada foi enviado de novo.' : 'Aviso removido.', 'info')
}

/** Ao abrir o app, retoma jobs que estavam em andamento. */
export function resumeAll() {
  for (const n of useStore.getState().nodes) {
    if (n.type !== 'generate') continue
    const d = n.data as GenData
    if (d.run.status === 'running') {
      if (d.run.jobId) {
        track(
          n.id,
          follow(n.id, d.run.jobId).catch((e) => failRun(n.id, e)),
        )
      } else if (d.run.detail === 'enviando') {
        setRun(n.id, {
          status: 'error',
          detail: undefined,
          error: 'A página foi fechada no meio do envio. O vídeo pode ter sido criado: confira em openrouter.ai/activity antes de gerar de novo.',
        })
      } else setRun(n.id, { status: 'idle', detail: undefined })
    }
  }
}

/** "Executar tudo": gera só os nós que ainda não têm vídeo (nunca refaz os prontos), com confirmação de custo. */
export async function runAll() {
  const gens = useStore.getState().nodes.filter((n) => n.type === 'generate')
  const missing = gens.filter((n) => !(n.data as GenData).result && !running.has(n.id))
  if (!missing.length) {
    useStore
      .getState()
      .toast(gens.length ? 'Todos os nós já têm vídeo. Para refazer um, use "Gerar de novo" no próprio nó.' : 'Nenhum nó de geração no canvas.', 'info')
    return
  }
  await requestRun(missing.map((n) => n.id))
}

export function isRunning(nodeId: string) {
  return running.has(nodeId)
}
