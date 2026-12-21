// Proteções da API local (/local-api) e do proxy (/openrouter).
//
// Por que existe: a API local só aceitava conexões do próprio PC (127.0.0.1), mas QUALQUER site aberto no
// navegador também roda no seu PC. Um site malicioso podia mandar um POST "simples" (sem pré-checagem de CORS)
// para http://127.0.0.1:47831/local-api/... e, por exemplo, aumentar os limites de gasto, trocar a chave ou
// aprovar orçamento e ligar o piloto automático do Estúdio. Também existe o truque de "DNS rebinding"
// (um domínio que passa a apontar para 127.0.0.1) para ler as respostas.
//
// Regras (todas precisam passar):
//  1. Host da requisição precisa ser localhost / 127.0.0.1 / [::1]  -> barra DNS rebinding.
//  2. Se vier o cabeçalho Origin, ele também precisa ser localhost   -> barra sites de fora (CSRF).
//  3. Sec-Fetch-Site "cross-site" é recusado                         -> barra até pedidos sem Origin (ex.: <video src>).
// O próprio app (Vite em localhost:5173 ou o app instalado em 127.0.0.1:47831) passa em todas.

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function hostnameOf(hostHeader) {
  const h = String(hostHeader ?? '').trim().toLowerCase()
  if (!h) return ''
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1) // [::1]:porta
  return h.split(':')[0]
}

export function isLoopbackHost(hostHeader) {
  return LOOPBACK.has(hostnameOf(hostHeader))
}

export function isLoopbackOrigin(origin) {
  if (origin == null || origin === '') return true // sem Origin: navegação/pedido do próprio app
  if (origin === 'null') return false // iframes sandbox, arquivos locais etc.
  try {
    const u = new URL(origin)
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK.has(u.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Devolve null se a requisição pode seguir, ou o motivo da recusa. */
export function rejectReason(req) {
  const h = req.headers ?? {}
  if (!isLoopbackHost(h.host)) return 'host'
  if (!isLoopbackOrigin(h.origin)) return 'origin'
  if (String(h['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') return 'cross-site'
  return null
}

export function isLocalSocket(req) {
  const a = req.socket?.remoteAddress ?? ''
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'
}

/** Responde 403 e devolve true se a requisição não vier do próprio app. */
export function denyIfForeign(req, res) {
  const why = !isLocalSocket(req) ? 'somente este computador' : rejectReason(req)
  if (!why) return false
  res.statusCode = 403
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ error: `acesso negado (${why}): a API local só atende o próprio app VideoMaking` }))
  return true
}
