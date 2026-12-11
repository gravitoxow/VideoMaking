import react from '@vitejs/plugin-react'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, join, resolve } from 'node:path'
import { defineConfig, type Connect, type Plugin } from 'vite'
import { checkBudget, limits, recordSpend, summary } from './tools/spend.mjs'
import { handle as studioHandle } from './tools/studio/api.mjs'

// Todas as chamadas à API passam por /openrouter -> https://openrouter.ai
// (evita problemas de CORS e mantém a chave só entre seu navegador e a OpenRouter).
const proxy = {
  '/openrouter': {
    target: 'https://openrouter.ai',
    changeOrigin: true,
    secure: true,
    rewrite: (p: string) => p.replace(/^\/openrouter/, ''),
  },
}

const ROOT = resolve(import.meta.dirname)
const OUTPUTS = join(ROOT, 'outputs')
const ENV_FILE = join(ROOT, '.env.local')

function readEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) return {}
  const out: Record<string, string> = {}
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

function writeEnv(patch: Record<string, string | undefined>) {
  const env = readEnv()
  for (const [k, v] of Object.entries(patch)) {
    if (v) env[k] = v
    else delete env[k]
  }
  const body = Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
  writeFileSync(ENV_FILE, `# Gerado pelo VideoMaking. Não comite este arquivo.\n${body}\n`)
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, reject) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      try {
        resolveBody(JSON.parse(raw || '{}'))
      } catch (e) {
        reject(e)
      }
    })
  })
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function isLocal(req: IncomingMessage) {
  const a = req.socket.remoteAddress ?? ''
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'
}

/**
 * API local usada pelo app para:
 *  - listar/servir os vídeos que a CLI e o Claude (MCP) salvam em outputs/
 *  - salvar a chave da OpenRouter em .env.local para a CLI e o Claude usarem
 */
const localApi: Connect.NextHandleFunction = (req, res, next) => {
  const url = new URL(req.url ?? '/', 'http://x')
  if (!url.pathname.startsWith('/local-api/')) return next()
  if (!isLocal(req)) return json(res, 403, { error: 'somente localhost' })

  if (url.pathname.startsWith('/local-api/studio')) {
    void studioHandle(req, res, url)
    return
  }

  if (url.pathname === '/local-api/status' && req.method === 'GET') {
    return json(res, 200, { hasKey: !!readEnv().OPENROUTER_API_KEY })
  }

  if (url.pathname === '/local-api/outputs' && req.method === 'GET') {
    if (!existsSync(OUTPUTS)) return json(res, 200, [])
    const items = readdirSync(OUTPUTS)
      .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
      .sort()
      .reverse()
      .slice(0, 200)
      .map((f) => {
        try {
          const r = JSON.parse(readFileSync(join(OUTPUTS, f), 'utf8'))
          delete r.path
          return r
        } catch {
          return null
        }
      })
      .filter(Boolean)
    return json(res, 200, items)
  }

  if (url.pathname.startsWith('/local-api/outputs/file/') && req.method === 'GET') {
    const name = basename(decodeURIComponent(url.pathname.slice('/local-api/outputs/file/'.length)))
    const file = join(OUTPUTS, name)
    if (!name.endsWith('.mp4') || !existsSync(file)) return json(res, 404, { error: 'não encontrado' })
    const size = statSync(file).size
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/)
    res.setHeader('Content-Type', 'video/mp4')
    res.setHeader('Accept-Ranges', 'bytes')
    if (url.searchParams.has('download')) res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
    if (range) {
      const start = range[1] ? Number(range[1]) : 0
      const end = range[2] ? Number(range[2]) : size - 1
      res.statusCode = 206
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
      res.setHeader('Content-Length', end - start + 1)
      return createReadStream(file, { start, end }).pipe(res)
    }
    res.setHeader('Content-Length', size)
    return createReadStream(file).pipe(res)
  }

  if (url.pathname === '/local-api/key' && req.method === 'POST') {
    readBody(req)
      .then(({ apiKey }) => {
        writeEnv({ OPENROUTER_API_KEY: typeof apiKey === 'string' ? apiKey.trim() : undefined })
        json(res, 200, { ok: true })
      })
      .catch((e) => json(res, 400, { error: String(e) }))
    return
  }

  // ---- controle de gastos (compartilhado com CLI e Claude) ----
  if (url.pathname === '/local-api/spend' && req.method === 'GET') return json(res, 200, summary())

  if (url.pathname === '/local-api/spend/check' && req.method === 'POST') {
    readBody(req)
      .then(({ usd, count }) => {
        try {
          checkBudget(typeof usd === 'number' ? usd : null, typeof count === 'number' ? count : 1)
          json(res, 200, { ok: true, ...summary() })
        } catch (e) {
          json(res, 409, { error: e instanceof Error ? e.message : String(e), ...summary() })
        }
      })
      .catch((e) => json(res, 400, { error: String(e) }))
    return
  }

  if (url.pathname === '/local-api/spend/record' && req.method === 'POST') {
    readBody(req)
      .then((b) => {
        recordSpend({
          usd: typeof b.usd === 'number' ? b.usd : null,
          job_id: String(b.job_id ?? ''),
          source: 'app',
          model: String(b.model ?? ''),
        })
        json(res, 200, summary())
      })
      .catch((e) => json(res, 400, { error: String(e) }))
    return
  }

  if (url.pathname === '/local-api/settings' && req.method === 'POST') {
    readBody(req)
      .then((b) => {
        const cur = limits()
        const val = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 ? String(v) : String(d))
        writeEnv({
          VM_DAILY_LIMIT_USD: val(b.daily, cur.daily),
          VM_MAX_PER_VIDEO_USD: val(b.perVideo, cur.perVideo),
          VM_CONFIRM_ABOVE_USD: val(b.confirmAbove, cur.confirmAbove),
        })
        json(res, 200, summary())
      })
      .catch((e) => json(res, 400, { error: String(e) }))
    return
  }
  next()
}

const localApiPlugin: Plugin = {
  name: 'videomaking-local-api',
  configureServer: (s) => void s.middlewares.use(localApi),
  configurePreviewServer: (s) => void s.middlewares.use(localApi),
}

export default defineConfig({
  plugins: [react(), localApiPlugin],
  server: { port: 5173, open: true, proxy, watch: { ignored: [`${OUTPUTS}/**`, `${join(ROOT, 'studio')}/**`] } },
  preview: { port: 4173, proxy },
})
