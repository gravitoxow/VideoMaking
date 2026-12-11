#!/usr/bin/env node
// CLI do VideoMaking.  Uso: npm run vm -- <comando> [opções]
import { parseArgs } from 'node:util'
import {
  buildRequest,
  config,
  describeRequest,
  enhancePrompt,
  estimateCost,
  follow,
  listModels,
  listOutputs,
  refsSummary,
  submit,
  writeEnvValue,
} from './core.mjs'

const HELP = `
VideoMaking CLI — gere vídeos com IA pelo terminal

  npm run vm -- gerar "descrição do vídeo" [opções]
  npm run vm -- status <job_id>
  npm run vm -- listar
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
  -a, --aprimorar           reescreve o prompt com IA (guia do HappyWan) antes de gerar
  -m, --modelo <id>         outro modelo de vídeo da OpenRouter
  -y, --sim                 não pedir confirmação do custo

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
  const request = rest.join(' ').trim()
  if (!request) throw new Error('Descreva o vídeo: npm run vm -- gerar "..."')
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
    o.prompt = await enhancePrompt(request, { ...o, refsSummary: refsSummary(o.references) })
    console.log(`\n${o.prompt}\n`)
  }
  const cost = estimateCost(o.resolution, o.duration)
  console.log(`🎬 ${o.model ?? config().defaultModel} · ${o.duration}s · ${o.resolution}${o.aspectRatio ? ' · ' + o.aspectRatio : ''}${o.audio ? ' · com áudio' : ''}${cost != null ? ` · ≈ $${cost.toFixed(2)}` : ''}`)
  if (o.references.length) console.log(`   Referências: ${refsSummary(o.references)}`)
  if (!(await confirm('Gerar? [S/n] '))) return
  const body = buildRequest(o)
  o.seed = body.seed
  const job = await submit(body)
  console.log(`   job ${job.id}`)
  const rec = await follow(job.id, { ...describeRequest(o), seed: body.seed }, {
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
