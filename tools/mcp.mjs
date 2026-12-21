#!/usr/bin/env node
// Servidor MCP do VideoMaking: deixa o Claude, o Codex (ChatGPT) e outras IAs com MCP gerarem vídeos
// com a sua chave da OpenRouter. Os vídeos vão para outputs/ e aparecem na galeria do app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  GUIDE,
  HAPPYWAN,
  assertBalance,
  buildRequest,
  config,
  describeRequest,
  follow,
  inputVideoSeconds,
  listModels,
  listOutputs,
  refsSummary,
  startGeneration,
} from './lib/core.mjs'
import { limits, summary } from './lib/spend.mjs'
import { estimateLive } from './studio/videoModels.mjs'
import { readFileSync } from 'node:fs'

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  } catch {
    return '0.0.0'
  }
})()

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
      note: 'O vídeo foi salvo em outputs/ e já aparece na Galeria do app VideoMaking (aba IAs / CLI).',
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
  { name: 'videomaking', version: VERSION },
  {
    instructions: `VideoMaking gera vídeos com IA (modelo padrão: ${HAPPYWAN.id}) usando a chave OpenRouter do usuário.
Fluxo esperado:
1. Leia get_prompt_guide uma vez por conversa (ou siga as regras abaixo).
2. Transforme o pedido do usuário num prompt completo em inglês seguindo o guia, com decisões de filmagem (fonte de luz, posição da câmera, peso do corpo, gesto) e sem adjetivos como "cinematic": linha geral, citação das referências (Image 1, Video 1, Audio 1 na ordem enviada; no meta/muse-video-2 é @Image1, @Video1, @Audio1), shots com tempo [0-3s], diálogo/sons, estilo e luz, linha "Avoid:".
Modelos embutidos: alibaba/happywan (padrão, 2-45 s, 480p/720p/1080p, quadro inicial/final, até 50 imagens), alibaba/happywan-prime (mesmas entradas, mais rápido e mais caro) e meta/muse-video-2 (Meta, 4-30 s, só 720p, áudio sempre incluso, até 20 imagens/5 vídeos/5 áudios de referência, sem quadro inicial/final e sem seed; para editar um vídeo, envie-o como referência e comece o prompt com "Edit @Video1: ...").
3. Escolha parâmetros sensatos se o usuário não disser (duração, resolução, proporção, áudio) e diga a ele o custo estimado.
4. Chame generate_video UMA vez por vídeo pedido. Se voltar "running", use check_video (nunca chame generate_video de novo para o mesmo pedido: isso cobra outra vez). Se a ferramenta der timeout ou erro de conexão, use list_videos/check_video para ver se o job já existe antes de qualquer nova tentativa.
5. Se voltar "needs_confirmation", mostre o custo ao usuário e só chame de novo com user_confirmed=true depois que ele disser sim.
6. Mostre ao usuário o prompt final usado, o caminho do arquivo e o custo.
Para evitar recusas da moderação (que desperdiçam tempo e podem custar créditos): escreva de forma neutra e descritiva, sem nomes de pessoas reais famosas, marcas ou personagens protegidos, sem violência explícita, nudez ou menores em contexto sensível. Se o pedido provavelmente será recusado pelas regras do provedor, avise o usuário e sugira uma alternativa ANTES de gerar. Nunca tente contornar os filtros de segurança do provedor.
Caminhos de arquivos locais (imagens, vídeos, áudios) são aceitos como referência; URLs também.`,
  },
)

server.registerTool(
  'get_prompt_guide',
  {
    title: 'Guia de prompts (HappyWan e Muse Video 2)',
    description: 'Returns the prompt-writing guide for HappyWan, HappyWan Prime and Muse Video 2 (formula, shot syntax, reference citation, audio, negative line, parameter defaults). Read it before writing a video prompt.',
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
      'Generates a video on OpenRouter (default model alibaba/happywan) and saves the MP4 locally. ALWAYS pass a fully engineered English prompt written with get_prompt_guide, not the raw user request. HappyWan / HappyWan Prime: text-to-video, first/last frame image-to-video, references (up to 50 images, 10 videos, 10 audios; cite them as Image N / Video N / Audio N in upload order), and edit/extend of a previous job. meta/muse-video-2 (Meta): 4-30 s, 720p only, audio always on, references up to 20 images / 5 videos / 5 audios cited as @Image1 / @Video1 / @Audio1, no first/last frame, no seed; to edit a video pass it as a reference and start the prompt with "Edit @Video1: ...". Costs money: HappyWan about $0.05/s at 480p, $0.10/s at 720p, $0.20/s at 1080p; HappyWan Prime $0.068 / $0.14 / $0.28 per second; Muse Video 2 $0.08/s (plus $0.08/s of input video).',
    inputSchema: {
      prompt: z.string().min(1).describe('Final engineered prompt (English), following the guide'),
      original_request: z.string().optional().describe("The user's request in their own words, kept for the history"),
      title: z.string().optional().describe('Short title for the file name'),
      model: z.string().optional().describe(`OpenRouter video model id. Default ${HAPPYWAN.id}`),
      duration: z.number().int().min(1).max(45).optional().describe('Seconds (HappyWan/Prime: 2-45, Muse Video 2: 4-30). Default 5'),
      resolution: z.enum(['480p', '720p', '1080p', '360p', '768p', '1K', '2K', '4K']).optional().describe('Default 720p'),
      aspect_ratio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21']).optional().describe('Ignored when a first frame is given'),
      audio: z.boolean().optional().describe('Generate audio with the video. Default true (Muse Video 2 always has audio)'),
      seed: z.number().int().optional().describe('Reuse a seed to keep composition between tweaks (not supported by Muse Video 2)'),
      first_frame: z.string().optional().describe('Image path/URL used as the first frame'),
      last_frame: z.string().optional().describe('Image path/URL used as the last frame'),
      references: z.array(refSchema).optional().describe('Reference images/videos/audios, in the order they are cited'),
      task: z.enum(['generate', 'edit', 'extend']).optional().describe('edit/extend need previous_job_id'),
      previous_job_id: z.string().optional().describe('job_id of an earlier generation, for edit/extend'),
      provider_options: z.record(z.string(), z.any()).optional().describe('Advanced passthrough sent as provider.options'),
      wait_seconds: z.number().int().min(0).max(600).optional().describe('How long to wait before returning (default 45). The job keeps running and downloads by itself; use check_video afterwards.'),
      user_confirmed: z.boolean().optional().describe('Set true only after the user explicitly approved the cost shown in a needs_confirmation answer'),
      force_new: z.boolean().optional().describe('Generate even if the identical request was sent in the last 15 minutes (costs again). Only when the user explicitly wants another variation.'),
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
      buildRequest(o) // valida antes de qualquer gasto
      const estimate = await estimateLive(o.model || config().defaultModel, o.resolution, o.duration, await inputVideoSeconds(o))
      o.estimate = estimate
      const l = limits()
      if (!a.user_confirmed && (estimate == null || estimate > l.confirmAbove)) {
        return text({
          status: 'needs_confirmation',
          estimated_cost_usd: estimate,
          message:
            estimate == null
              ? 'O preço deste modelo é desconhecido. Pergunte ao usuário se pode gerar e chame de novo com user_confirmed=true.'
              : `Custo estimado de $${estimate.toFixed(2)} (acima de $${l.confirmAbove.toFixed(2)}). Mostre o custo ao usuário e, se ele aprovar, chame de novo com user_confirmed=true.`,
          spending: summary(),
        })
      }
      await assertBalance(estimate)
      const started = await startGeneration(o, { force: !!a.force_new })
      const jobId = started.duplicateOf ?? started.job.id
      o.seed = started.body.seed
      const entry = jobs.get(jobId) ?? track(jobId, { ...describeRequest(o), seed: started.body.seed })
      await waitFor(entry, a.wait_seconds ?? 45)
      return text(
        report(jobId, entry, {
          estimated_cost_usd: started.estimate,
          references_order: refsSummary(o.references, o.model || config().defaultModel) || null,
          ...(started.duplicateOf
            ? { duplicate: 'Este mesmo pedido já tinha sido enviado há menos de 15 min; nada foi cobrado de novo. Este é o job original.' }
            : {}),
          spending: summary(),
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
      wait_seconds: z.number().int().min(0).max(600).optional().describe('Default 50'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ job_id, wait_seconds }) => {
    let entry = jobs.get(job_id)
    if (!entry) {
      const done = listOutputs(500).find((r) => r.job_id === job_id)
      if (done) return text({ status: 'completed', job_id, file: done.path, cost_usd: done.cost, prompt_used: done.prompt })
      // só acompanha um job existente; nunca cria um novo
      entry = track(job_id, { prompt: '', source: 'claude' })
    }
    await waitFor(entry, wait_seconds ?? 50)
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
  'get_spending',
  {
    title: 'Gastos de hoje',
    description: "Shows today's estimated spend and the configured limits (daily, per video, confirmation threshold).",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => text(summary()),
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
