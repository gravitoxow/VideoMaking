// Utilitários HTTP compartilhados pela API local e pela API do Estúdio.
import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { basename } from 'node:path'

export function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

/** Lê o corpo JSON com limite de tamanho (evita que um pedido gigante trave o app). */
export function readJsonBody(req, maxBytes = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let n = 0
    let failed = false
    req.on('data', (c) => {
      if (failed) return
      n += c.length
      if (n > maxBytes) {
        failed = true
        reject(Object.assign(new Error('pedido grande demais'), { status: 413 }))
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (failed) return
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      } catch (e) {
        reject(Object.assign(e, { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** Grava o corpo do pedido num arquivo, sem passar pela memória, com limite de tamanho. */
export async function saveBody(req, file, maxBytes) {
  let n = 0
  const gate = new Transform({
    transform(chunk, _, done) {
      n += chunk.length
      done(n > maxBytes ? Object.assign(new Error('arquivo grande demais'), { status: 413 }) : null, chunk)
    },
  })
  await pipeline(req, gate, createWriteStream(file))
  if (!n) throw Object.assign(new Error('arquivo vazio'), { status: 400 })
}

/**
 * Interpreta um cabeçalho Range ("bytes=a-b", "bytes=a-" ou "bytes=-n").
 * Devolve {start, end}, null (sem Range válido = arquivo inteiro) ou 'unsatisfiable'.
 */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? '').trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start
  let end
  if (m[1] === '') {
    // sufixo: os últimos n bytes
    const n = Number(m[2])
    if (n === 0) return 'unsatisfiable'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

/** Envia um arquivo com suporte a Range (o <video> do navegador precisa disso para pular no vídeo). */
export function sendFile(req, res, file, { contentType = 'application/octet-stream', download = false, cache = 'no-cache', filename } = {}) {
  const size = statSync(file).size
  res.setHeader('Content-Type', contentType)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', cache)
  if (download) {
    const name = filename || basename(file)
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`)
  }
  const r = req.headers.range ? parseRange(req.headers.range, size) : null
  if (r === 'unsatisfiable') {
    res.statusCode = 416
    res.setHeader('Content-Range', `bytes */${size}`)
    return res.end()
  }
  const stream = r ? createReadStream(file, { start: r.start, end: r.end }) : createReadStream(file)
  if (r) {
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${r.start}-${r.end}/${size}`)
    res.setHeader('Content-Length', r.end - r.start + 1)
  } else {
    res.setHeader('Content-Length', size)
  }
  stream.on('error', () => res.destroy())
  if (req.method === 'HEAD') {
    stream.destroy()
    return res.end()
  }
  // Sair da galeria ou cancelar um download interrompe a resposta antes do fim.
  // Libere o descritor mesmo com a leitura em pausa, para o Windows liberar a pasta.
  res.once('close', () => stream.destroy())
  stream.pipe(res)
}
