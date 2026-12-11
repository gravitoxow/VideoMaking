#!/usr/bin/env node
// Servidor MCP do VideoMaking: deixa o Claude (Desktop ou Claude Code) gerar vídeos
// com a sua chave da OpenRouter. Os vídeos vão para outputs/ e aparecem na galeria do app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  GUIDE,
  HAPPYWAN,
  buildRequest,
  config,
  describeRequest,
  estimateCost,
  follow,
  listModels,
  listOutputs,
  refsSummary,
  submit,
} from './core.mjs'

const jobs = new Map() // job_id -> { promise, result?, error?, progress? }

function track(jobId, meta) {
  const entry = { status: 'pending', progress: null }
  entry.promise = follow(jobId, meta, {
    onProgress: (p) => {
      entry.status = p.status
      entry.progress = p.progress
    },
  })
    .then((r) => {
      entry.status = 'completed'
      entry.result = r
      return r
    })
    .catch((e) => {
      entry.status = 'failed'
      entry.error = e.message
      throw e
    })
  entry.promise.catch(() => {})
  jobs.set(jobId, entry)
  return entry
}

async function waitFor(entry, seconds) {
  if (seconds <= 0) return
  await Promise.race([entry.promise.catch(() => {}), new Promise((r) => setTimeout(r, seconds * 1000))])
}

function report(jobId, entry, extra = {}) {
  if (entry.result) {
    const r = entry.result
    return {
      status: 'completed',
      job_id: jobId,
      file: r.path,
      cost_usd: r.cost,
      prompt_used: r.prompt,
      seed: r.seed,
      note: 'O vídeo foi salvo em outputs/ e já aparece na Galeria do app VideoMaking (aba Claude).',
      ...extra,
    }
  }
  if (entry.error) return { status: 'failed', job_id: jobId, error: entry.error, ...extra }
  return {
    status: 'running',
    job_id: jobId,
    detail: entry.status,
    progress: entry.progress,
    next_step: 'Chame check_video com este job_id para esperar mais. O download acontece sozinho quando terminar.',
    ...extra,
  }
}

const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] })

const server = new McpServer(
  { name: 'videomaking', version: '0.2.0' },
  {
    instructions: `VideoMaking gera vídeos com IA (modelo padrão: ${HAPPYWAN.id}) usando a chave OpenRouter do usuário.
Fluxo esperado:
1. Leia get_prompt_guide uma vez por conversa (ou siga as regras abaixo).
2. Transforme o pedido do usuário num prompt cinematográfico completo em inglês seguindo o guia: linha geral, citação das referências (Image 1, Video 1, Audio 1 na ordem enviada), shots com tempo [0-3s], diálogo/sons, estilo e luz, linha "Avoid:".
3. Escolha parâmetros sensatos se o usuário não disser (duração, resolução, proporção, áudio) e diga a ele o custo estimado.
4. Chame generate_video. Se voltar "running", chame check_video até completar.
5. Mostre ao usuário o prompt final usado, o caminho do arquivo e o custo.
Caminhos de arquivos locais (imagens, vídeos, áudios) são aceitos como referência; URLs também.`,
  },
)

server.registerTool(
  'get_prompt_guide',
  {
    title: 'Guia de prompts do HappyWan',
    description: 'Returns the prompt-writing guide for HappyWan (formula, shot syntax, reference citation, audio, negative line, parameter defaults). Read it before writing a video prompt.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => text(GUIDE),
)

const refSchema = z.object({
  path: z.string().describe('Local file path or https URL'),
  kind: z.enum(['image', 'video', 'audio']).optional().describe('Detected from the extension when omitted'),
})

server.registerTool(
  'generate_video',
  {
    title: 'Gerar vídeo',
    description:
      'Generates a video on OpenRouter (default model alibaba/happywan) and saves the MP4 locally. ALWAYS pass a fully engineered English prompt written with get_prompt_guide, not the raw user request. Supports text-to-video, first/last frame image-to-video, references (up to 50 images, 10 videos, 10 audios; cite them as Image N / Video N / Audio N in upload order), and edit/extend of a previous job. Costs money: HappyWan is about $0.05/s at 480p, $0.10/s at 720p, $0.20/s at 1080p.',
    inputSchema: {
      prompt: z.string().min(1).describe('Final engineered prompt (English), following the guide'),
      original_request: z.string().optional().describe("The user's request in their own words, kept for the history"),
      title: z.string().optional().describe('Short title for the file name'),
      model: z.string().optional().describe(`OpenRouter video model id. Default ${HAPPYWAN.id}`),
      duration: z.number().int().min(1).max(45).optional().describe('Seconds (HappyWan: 1-45). Default 5'),
      resolution: z.enum(['480p', '720p', '1080p', '360p', '768p', '1K', '2K', '4K']).optional().describe('Default 720p'),
      aspect_ratio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21']).optional().describe('Ignored when a first frame is given'),
      audio: z.boolean().optional().describe('Generate audio with the video. Default true'),
      seed: z.number().int().optional().describe('Reuse a seed to keep composition between tweaks'),
      first_frame: z.string().optional().describe('Image path/URL used as the first frame'),
      last_frame: z.string().optional().describe('Image path/URL used as the last frame'),
      references: z.array(refSchema).optional().describe('Reference images/videos/audios, in the order they are cited'),
      task: z.enum(['generate', 'edit', 'extend']).optional().describe('edit/extend need previous_job_id'),
      previous_job_id: z.string().optional().describe('job_id of an earlier generation, for edit/extend'),
      provider_options: z.record(z.string(), z.any()).optional().describe('Advanced passthrough sent as provider.options'),
      wait_seconds: z.number().int().min(0).max(600).optional().describe('How long to wait before returning (default 240). The job keeps running and downloads by itself.'),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  async (a) => {
    const o = {
      prompt: a.prompt,
      originalRequest: a.original_request,
      title: a.title,
      model: a.model,
      duration: a.duration ?? 5,
      resolution: a.resolution ?? '720p',
      aspectRatio: a.aspect_ratio,
      audio: a.audio ?? true,
      seed: a.seed,
      firstFrame: a.first_frame,
      lastFrame: a.last_frame,
      references: a.references ?? [],
      task: a.task,
      previousJobId: a.previous_job_id,
      providerOptions: a.provider_options,
      source: 'claude',
    }
    try {
      const body = buildRequest(o)
      o.seed = body.seed
      const job = await submit(body)
      const entry = track(job.id, { ...describeRequest(o), seed: body.seed })
      await waitFor(entry, a.wait_seconds ?? 240)
      return text(
        report(job.id, entry, {
          estimated_cost_usd: estimateCost(o.resolution, o.duration),
          references_order: refsSummary(o.references) || null,
        }),
      )
    } catch (e) {
      return { ...text(`Erro: ${e.message}`), isError: true }
    }
  },
)

server.registerTool(
  'check_video',
  {
    title: 'Ver andamento',
    description: 'Waits for / reports a video job started by generate_video. Returns the saved file when done.',
    inputSchema: {
      job_id: z.string(),
      wait_seconds: z.number().int().min(0).max(600).optional().describe('Default 120'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ job_id, wait_seconds }) => {
    let entry = jobs.get(job_id)
    if (!entry) {
      const done = listOutputs(500).find((r) => r.job_id === job_id)
      if (done) return text({ status: 'completed', job_id, file: done.path, cost_usd: done.cost, prompt_used: done.prompt })
      entry = track(job_id, { prompt: '', source: 'claude' })
    }
    await waitFor(entry, wait_seconds ?? 120)
    return text(report(job_id, entry))
  },
)

server.registerTool(
  'list_videos',
  {
    title: 'Vídeos gerados',
    description: 'Lists recent videos saved by VideoMaking (CLI and Claude): file path, job_id, prompt, params, cost.',
    inputSchema: { limit: z.number().int().min(1).max(200).optional() },
    annotations: { readOnlyHint: true },
  },
  async ({ limit }) => text(listOutputs(limit ?? 20)),
)

server.registerTool(
  'list_models',
  {
    title: 'Modelos de vídeo',
    description: 'Lists the video models available on OpenRouter with their supported durations, resolutions, aspect ratios, inputs and pricing.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => text(await listModels()),
)

server.registerPrompt(
  'criar-video',
  {
    title: 'Criar vídeo',
    description: 'Descreva o vídeo; o Claude escreve o prompt ideal e gera.',
    argsSchema: { pedido: z.string().describe('O que você quer no vídeo') },
  },
  ({ pedido }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Quero um vídeo: ${pedido}\n\nSiga o guia abaixo para escrever o prompt, escolha bons parâmetros, me diga o custo estimado e gere com generate_video.\n\n${GUIDE}`,
        },
      },
    ],
  }),
)

if (!config().apiKey) console.error('[videomaking] Aviso: chave OPENROUTER_API_KEY não configurada (.env.local).')
await server.connect(new StdioServerTransport())
