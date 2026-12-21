// API local (/local-api/*): vídeos da CLI/Claude, chave compartilhada, gastos e Estúdio.
// Usada tanto pelo servidor de desenvolvimento (Vite) quanto pelo app instalado (Electron).
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { directPrompt, getBalance, refsSummary } from './core.mjs'
import { readEnvFile, writeEnv } from './env.mjs'
import { finishToOutputs } from './finish.mjs'
import { readJsonBody, saveBody, sendFile, sendJson as json } from './http.mjs'
import { OUTPUTS_DIR } from './paths.mjs'
import { videoRanking } from './ranking.mjs'
import { denyIfForeign } from './security.mjs'
import { checkBudget, commitReservation, limits, markReservationUncertain, releaseReservation, reserve, settleSpend, summary } from './spend.mjs'
import { handle as studioHandle } from '../studio/api.mjs'

const OUTPUTS = OUTPUTS_DIR

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const usdOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Rotas POST com corpo JSON pequeno: (body) => resposta (ou promessa). Erro com .status vira esse código. */
const POST = {
  '/local-api/key': ({ apiKey }) => {
    writeEnv({ OPENROUTER_API_KEY: typeof apiKey === 'string' ? apiKey : undefined })
    return { ok: true }
  },
  '/local-api/spend/check': ({ usd, count }) => {
    checkBudget(usdOrNull(usd), typeof count === 'number' ? count : 1)
    return { ok: true, ...summary() }
  },
  // Fluxo do app: reserva -> envia -> confirma (ou devolve se a OpenRouter recusou).
  '/local-api/spend/reserve': (b) => {
    const id = reserve({ usd: usdOrNull(b.usd), count: typeof b.count === 'number' ? b.count : 1, model: str(b.model), source: 'app' })
    return { ok: true, reservation: id, ...summary() }
  },
  '/local-api/spend/commit': (b) => ({ ok: commitReservation(str(b.reservation), str(b.job_id)), ...summary() }),
  '/local-api/spend/release': (b) => ({ ok: releaseReservation(str(b.reservation)), ...summary() }),
  '/local-api/spend/uncertain': (b) => ({ ok: markReservationUncertain(str(b.reservation), str(b.reason)), ...summary() }),
  '/local-api/spend/settle': (b) => ({ ok: settleSpend(str(b.job_id), usdOrNull(b.usd)), ...summary() }),
  // Canvas -> Dirigir: reescreve o texto como direção de cena (uma chamada de texto, reservada no limite do dia).
  '/local-api/direct': async (b) => {
    const prompt = str(b.prompt, 8000).trim()
    if (!prompt) throw new Error('Escreva o que você quer ver antes de pedir a direção.')
    const model = str(b.model) || undefined
    const refs = (Array.isArray(b.references) ? b.references : []).slice(0, 70).map((r) => ({ path: str(r?.name, 80) || 'sem nome', kind: ['image', 'video', 'audio'].includes(r?.kind) ? r.kind : 'image' }))
    return directPrompt(prompt, {
      model,
      duration: usdOrNull(b.duration) ?? undefined,
      aspectRatio: str(b.aspectRatio, 10) || undefined,
      audio: b.audio !== false,
      firstFrame: !!b.firstFrame,
      lastFrame: !!b.lastFrame,
      task: b.task === 'edit' || b.task === 'extend' ? b.task : undefined,
      refsSummary: refsSummary(refs, model),
    })
  },
  '/local-api/settings': (b) => {
    const cur = limits()
    const val = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? String(v) : String(d))
    writeEnv({
      VM_DAILY_LIMIT_USD: val(b.daily, cur.daily),
      VM_MAX_PER_VIDEO_USD: val(b.perVideo, cur.perVideo),
      VM_CONFIRM_ABOVE_USD: val(b.confirmAbove, cur.confirmAbove),
    })
    return summary()
  },
}

/** Recebe um vídeo da Galeria e devolve o registro da cópia com acabamento. */
async function finishUpload(req, title) {
  const dir = mkdtempSync(join(tmpdir(), 'vm-acabamento-'))
  try {
    const src = join(dir, 'original.mp4')
    await saveBody(req, src, 1024 ** 3)
    return await finishToOutputs(src, { title })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function listOutputs() {
  if (!existsSync(OUTPUTS)) return []
  return readdirSync(OUTPUTS)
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
}

/**
 * API local usada pelo app para:
 *  - listar/servir os vídeos que a CLI e o Claude (MCP) salvam em outputs/
 *  - salvar a chave da OpenRouter em .env.local para a CLI e o Claude usarem
 *  - controle de gastos compartilhado e o Estúdio de curtas
 * Só atende o próprio app (ver tools/lib/security.mjs).
 */
export const localApi = (req, res, next) => {
  const url = new URL(req.url ?? '/', 'http://x')
  if (!url.pathname.startsWith('/local-api/')) return next()
  if (denyIfForeign(req, res)) return

  if (url.pathname.startsWith('/local-api/studio')) {
    void studioHandle(req, res, url)
    return
  }

  if (url.pathname === '/local-api/status' && req.method === 'GET') {
    return json(res, 200, { hasKey: !!readEnvFile().OPENROUTER_API_KEY })
  }

  if (url.pathname === '/local-api/outputs' && req.method === 'GET') return json(res, 200, listOutputs())

  if (url.pathname.startsWith('/local-api/outputs/file/') && (req.method === 'GET' || req.method === 'HEAD')) {
    let name
    try {
      name = basename(decodeURIComponent(url.pathname.slice('/local-api/outputs/file/'.length)))
    } catch {
      return json(res, 400, { error: 'nome inválido' })
    }
    const file = join(OUTPUTS, name)
    if (!name.endsWith('.mp4') || !existsSync(file)) return json(res, 404, { error: 'não encontrado' })
    return sendFile(req, res, file, { contentType: 'video/mp4', download: url.searchParams.has('download') })
  }

  if (url.pathname === '/local-api/spend' && req.method === 'GET') return json(res, 200, summary())

  if (url.pathname === '/local-api/balance' && req.method === 'GET') {
    void getBalance(url.searchParams.has('refresh'))
      .catch(() => ({ usd: null, source: 'unknown' }))
      .then((b) => json(res, 200, b))
    return
  }

  if (url.pathname === '/local-api/video-ranking' && req.method === 'GET') {
    void videoRanking(url.searchParams.has('refresh')).then((r) => json(res, 200, r))
    return
  }

  if (url.pathname === '/local-api/finish' && req.method === 'POST') {
    finishUpload(req, str(url.searchParams.get('title') ?? '', 80) || 'video').then(
      ({ path: _, ...record }) => json(res, 200, record),
      (e) => json(res, e?.status ?? 500, { error: `Não consegui aplicar o acabamento: ${e instanceof Error ? e.message.split('\n')[0] : e}` }),
    )
    return
  }

  const handler = req.method === 'POST' ? POST[url.pathname] : undefined
  if (handler) {
    readJsonBody(req)
      .then((b) => handler(b && typeof b === 'object' ? b : {}))
      .then((r) => json(res, 200, r))
      .catch((e) => {
        const status = e?.status ?? (url.pathname.startsWith('/local-api/spend/') ? 409 : 400)
        json(res, status, { error: e instanceof Error ? e.message : String(e), ...(status === 409 ? summary() : {}) })
      })
    return
  }
  next()
}
