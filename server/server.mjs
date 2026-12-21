// Servidor embutido do app instalado: serve o site (dist/), a API local (/local-api)
// e o proxy da OpenRouter (/openrouter). Faz o papel do Vite dev, só que dentro do app.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { config } from '../tools/lib/core.mjs'
import { localApi } from '../tools/lib/localApi.mjs'
import { denyIfForeign } from '../tools/lib/security.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json',
}

const TARGET = process.env.VM_OPENROUTER_ORIGIN || 'https://openrouter.ai'

async function proxyOpenRouter(req, res, url) {
  if (denyIfForeign(req, res)) return // só o próprio app usa o proxy
  const upstream = new URL(url.pathname.replace(/^\/openrouter/, '') + url.search, TARGET)
  if (upstream.origin !== new URL(TARGET).origin || !upstream.pathname.startsWith('/api/v1/')) {
    res.writeHead(403).end()
    return
  }
  const headers = {}
  for (const [k, v] of Object.entries(req.headers)) {
    if (['x-vm-session','cookie','host', 'origin', 'referer', 'connection', 'content-length', 'accept-encoding'].includes(k)) continue
    headers[k] = Array.isArray(v) ? v.join(', ') : v
  }
  try {
    if (headers.authorization === 'Bearer vm-desktop') {
      const key=config().apiKey
      if (!key) return res.writeHead(401).end()
      headers.authorization='Bearer '+key
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method)
    const r = await fetch(upstream, { method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: 'half' })
    res.statusCode = r.status
    r.headers.forEach((v, k) => {
      if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)) res.setHeader(k, v)
    })
    if (!r.body) return res.end()
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res)
  } catch (e) {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: { message: `Sem conexão com a OpenRouter: ${e instanceof Error ? e.message : e}` } }))
  }
}

function serveStatic(distDir, req, res, url) {
  let rel = decodeURIComponent(url.pathname)
  if (rel === '/') rel = '/index.html'
  let file = normalize(join(distDir, rel))
  if (!file.startsWith(distDir + sep) && file !== distDir) {
    res.statusCode = 403
    return res.end()
  }
  if (!existsSync(file) || !statSync(file).isFile()) file = join(distDir, 'index.html') // SPA
  res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream')
  if (file.includes(`${sep}assets${sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  else res.setHeader('Cache-Control', 'no-cache')
  createReadStream(file).pipe(res)
}

/** Sobe o servidor só em 127.0.0.1. A porta é fixa de propósito: o endereço (origem) guarda seus fluxos e a chave no app. */
export function startServer({ distDir, port, token }) {
  const server = createServer((req, res) => {
    if (token && req.headers['x-vm-session'] !== token) return res.writeHead(403).end()
    let url
    try {
      url = new URL(req.url ?? '/', 'http://x')
      decodeURIComponent(url.pathname)
    } catch { return res.writeHead(400).end() }
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: data: https:; style-src 'self' 'unsafe-inline'; connect-src 'self' https: blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    if (url.pathname.startsWith('/openrouter/') || url.pathname === '/openrouter') return void proxyOpenRouter(req, res, url)
    localApi(req, res, () => serveStatic(distDir, req, res, url))
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}
