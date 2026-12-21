#!/usr/bin/env node
// CLI do VideoMaking.  Uso: npm run vm -- <comando> [opções]
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  config,
  describeRequest,
  assertBalance,
  buildRequest,
  enhancePrompt,
  follow,
  inputVideoSeconds,
  listModels,
  listOutputs,
  refsSummary,
  startGeneration,
  writeEnvValue,
} from './lib/core.mjs'
import { summary } from './lib/spend.mjs'
import { estimateLive } from './studio/videoModels.mjs'

const HELP = `
VideoMaking CLI — gere vídeos com IA pelo terminal

  npm run vm -- gerar "descrição do vídeo" [opções]
  npm run vm -- status <job_id>
  npm run vm -- listar
  npm run vm -- acabamento <video.mp4>    (cor, brilho e grão de cinema no seu computador, sem custo)
  npm run vm -- modelos
  npm run vm -- chave sk-or-v1-...        (salva a chave em .env.local)

Opções de "gerar":
  -d, --duracao <s>         duração em segundos (padrão 5, HappyWan aceita 1–45)
  -r, --resolucao <res>     480p | 720p | 1080p (padrão 720p)
  -p, --proporcao <ar>      16:9 | 9:16 | 1:1 | 4:3 | 3:4 | 21:9
      --ref <arquivo|url>   referência (imagem, vídeo ou áudio). Repita para várias.
      --primeiro <img>      primeiro quadro (imagem → vídeo)
      --ultimo <img>        último quadro
      --estender <job_id>   continua um vídeo já gerado
      --editar <job_id>     edita um vídeo já gerado
      --sem-audio           não gerar áudio
      --seed <n>            repetir composição
  -a, --aprimorar           reescreve o prompt como direção de cena (com IA) antes de gerar
  -m, --modelo <id>         outro modelo de vídeo da OpenRouter
  -y, --sim                 não pedir confirmação do custo
  -f, --arquivo <txt>       lê o prompt de um arquivo (evita problemas de aspas no terminal)
      --novo                gerar mesmo se o mesmo pedido foi enviado há menos de 15 min

  npm run vm -- gastos      mostra o gasto de hoje e os limites

Exemplo:
  npm run vm -- gerar "minha personagem dançando na praia" --ref eu.png --ref musica.mp3 -d 8 -r 1080p -p 9:16 -a
`

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    duracao: { type: 'string', short: 'd' },
    resolucao: { type: 'string', short: 'r' },
    proporcao: { type: 'string', short: 'p' },
    ref: { type: 'string', multiple: true },
    primeiro: { type: 'string' },
    ultimo: { type: 'string' },
    estender: { type: 'string' },
    editar: { type: 'string' },
    'sem-audio': { type: 'boolean' },
    seed: { type: 'string' },
    aprimorar: { type: 'boolean', short: 'a' },
    modelo: { type: 'string', short: 'm' },
    titulo: { type: 'string', short: 't' },
    sim: { type: 'boolean', short: 'y' },
    novo: { type: 'boolean' },
    arquivo: { type: 'string', short: 'f' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})

const [cmd, ...rest] = positionals

async function confirm(q) {
  if (values.sim || !process.stdin.isTTY) return true
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const a = (await rl.question(q)).trim().toLowerCase()
  rl.close()
  return a === '' || a === 's' || a === 'sim' || a === 'y'
}

function bar(p) {
  const n = Math.round((p ?? 0) / 5)
  return `[${'█'.repeat(n)}${'·'.repeat(20 - n)}]`
}

async function gerar() {
  const request = (values.arquivo ? readFileSync(values.arquivo, 'utf8') : rest.join(' ')).trim()
  if (!request) throw new Error('Descreva o vídeo: npm run vm -- gerar "..."  (ou --arquivo prompt.txt)')
  const o = {
    prompt: request,
    originalRequest: request,
    title: values.titulo ?? request,
    model: values.modelo,
    duration: values.duracao ? Number(values.duracao) : 5,
    resolution: values.resolucao ?? '720p',
    aspectRatio: values.proporcao,
    audio: !values['sem-audio'],
    seed: values.seed ? Number(values.seed) : undefined,
    firstFrame: values.primeiro,
    lastFrame: values.ultimo,
    references: values.ref ?? [],
    task: values.estender ? 'extend' : values.editar ? 'edit' : 'generate',
    previousJobId: values.estender ?? values.editar,
    source: 'cli',
  }
  if (values.aprimorar) {
    process.stdout.write(`✨ Aprimorando o prompt com ${config().promptModel}…\n`)
    o.prompt = await enhancePrompt(request, { ...o, refsSummary: refsSummary(o.references, o.model || config().defaultModel) })
    console.log(`\n${o.prompt}\n`)
  }
  if (!Number.isFinite(o.duration) || o.duration <= 0) throw new Error(`Duração inválida: "${values.duracao}". Use um número de segundos, ex.: -d 8`)
  if (o.seed != null && !Number.isInteger(o.seed)) throw new Error(`Seed inválida: "${values.seed}". Use um número inteiro.`)
  const cost = await estimateLive(o.model ?? config().defaultModel, o.resolution, o.duration, await inputVideoSeconds(o))
  o.estimate = cost
  const sp = summary()
  console.log(`🎬 ${o.model ?? config().defaultModel} · ${o.duration}s · ${o.resolution}${o.aspectRatio ? ' · ' + o.aspectRatio : ''}${o.audio ? ' · com áudio' : ''}${cost != null ? ` · ≈ $${cost.toFixed(2)}` : ''}`)
  if (o.references.length) console.log(`   Referências: ${refsSummary(o.references, o.model || config().defaultModel)}`)
  console.log(`   Gasto hoje: $${sp.today.toFixed(2)} de $${sp.daily.toFixed(2)} · limite por vídeo $${sp.perVideo.toFixed(2)}`)
  if (cost == null) console.log('   ⚠️  Preço desconhecido para este modelo: o limite por vídeo não consegue barrar este envio (o custo real entra no gasto do dia quando terminar).')
  buildRequest(o) // recusa pedido impossível antes de reservar dinheiro
  await assertBalance(cost)
  if (!(await confirm('Gerar? [S/n] '))) return
  const started = await startGeneration(o, { force: values.novo })
  if (started.duplicateOf) {
    console.log(`   ⚠️  Você já enviou exatamente este pedido há pouco (job ${started.duplicateOf}). Acompanhando ele em vez de pagar de novo.`)
    console.log('      Para gerar outra variação mesmo assim, use --novo.')
  }
  const jobId = started.duplicateOf ?? started.job.id
  const body = started.body
  o.seed = body.seed
  console.log(`   job ${jobId}`)
  const rec = await follow(jobId, { ...describeRequest(o), seed: body.seed }, {
    onProgress: ({ status, progress }) => process.stdout.write(`\r   ${bar(progress)} ${status}${progress != null ? ' ' + Math.round(progress) + '%' : ''}        `),
  })
  process.stdout.write('\n')
  if (values.json) console.log(JSON.stringify(rec, null, 2))
  else console.log(`✅ Pronto: ${rec.path}${rec.cost != null ? `  (custou $${rec.cost})` : ''}\n   Também aparece na Galeria do app, aba "Claude / CLI".`)
}

async function main() {
  if (values.help || !cmd) return console.log(HELP)
  switch (cmd) {
    case 'gerar':
    case 'generate':
      return gerar()
    case 'status': {
      const id = rest[0]
      if (!id) throw new Error('Informe o job_id.')
      const rec = await follow(id, { prompt: '', source: 'cli' }, {
        onProgress: ({ status, progress }) => process.stdout.write(`\r   ${bar(progress)} ${status}        `),
      })
      process.stdout.write('\n')
      return console.log(`✅ ${rec.path}`)
    }
    case 'listar':
    case 'list':
      for (const r of listOutputs(30)) console.log(`${r.created_at.slice(0, 16).replace('T', ' ')}  ${r.job_id}  ${r.duration ?? '?'}s ${r.resolution ?? ''}  ${r.file}\n    ${(r.original_request || r.prompt || '').slice(0, 100)}`)
      return
    case 'acabamento': {
      if (!rest[0]) throw new Error('Informe o arquivo: npm run vm -- acabamento video.mp4')
      const { finishToOutputs } = await import('./lib/finish.mjs')
      console.log('🎞️  Aplicando o acabamento…')
      const r = await finishToOutputs(resolve(rest[0]), { title: basename(rest[0]).replace(/\.[^.]+$/, '') })
      return console.log(`✅ Pronto: ${r.path}`)
    }
    case 'gastos':
    case 'spend': {
      const g = summary()
      return console.log(`Hoje: $${g.today.toFixed(2)} de $${g.daily.toFixed(2)} (resta $${g.remaining.toFixed(2)}) · limite por vídeo $${g.perVideo.toFixed(2)}\nAjuste em .env.local: VM_DAILY_LIMIT_USD, VM_MAX_PER_VIDEO_USD`)
    }
    case 'modelos':
    case 'models':
      return console.log(JSON.stringify(await listModels(), null, 2))
    case 'chave':
    case 'key': {
      const k = rest[0]
      if (!k?.startsWith('sk-')) throw new Error('Passe a chave: npm run vm -- chave sk-or-v1-...')
      writeEnvValue('OPENROUTER_API_KEY', k)
      return console.log('🔑 Chave salva em .env.local (este arquivo não vai para o git).')
    }
    default:
      console.log(HELP)
  }
}

main().catch((e) => {
  console.error(`\n❌ ${e.message}`)
  process.exit(1)
})
