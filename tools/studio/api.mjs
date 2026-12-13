// API HTTP do Estúdio (usada pelo app React). Só aceita conexões do próprio computador.
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { recordSpendFor, writeEnvValue } from '../core.mjs'
import { readJsonBody, sendFile, sendJson } from '../http.mjs'
import { describeModels, findModel, fit, loadVideoModels, priceFor, cachedModels } from './videoModels.mjs'
import * as director from './director.mjs'
import { ROLE_OF } from './director.mjs'
import { assemble, assemblePlan, probe, toThumbnail } from './edit.mjs'
import { generateImage } from './images.mjs'
import { describeText, listTextModels, picks, resolveRoles } from './llm.mjs'
import { addSpend, createProject, deleteProject, dirOf, listProjects, loadProject, patchProject, remaining, safePath, saveAsset, saveProject, spent } from './project.mjs'
import { assertBudget, genRefImage, genStartFrame, isActive, newShotId, pause, reconcile, start } from './runner.mjs'
import { getSettings, hasGeminiKey, saveSettings } from './settings.mjs'

const json = sendJson
const readBody = (req) => readJsonBody(req, 40e6)

const FRAME_MODES = ['start_image', 'prev_last', 'none']

function view(p) {
  reconcile(p)
  const s = getSettings()
  const res = p.budget.resolution
  let priceUnknown = false
  const videos = p.shots
    .filter((x) => x.status !== 'done')
    .reduce((sum, x) => {
      const f = fit(findModel(s.videoModel), { duration: x.duration, resolution: res })
      const c = priceFor(s.videoModel, f.resolution, f.duration)
      if (c == null) priceUnknown = true
      return sum + (c ?? 0)
    }, 0)
  const imgs = p.refs.filter((r) => !r.image).length + p.shots.filter((x) => x.frameMode === 'start_image' && !x.startFrame).length + (p.outputs.thumb ? 0 : 1)
  const images = imgs * s.imageCostUsd
  return {
    ...p,
    spent: spent(p),
    remaining: p.budget.limit ? remaining(p) : 0,
    active: isActive(p.id),
    estimate: { priceUnknown, videos: round(videos), images: round(images), total: round(videos + images + 0.5) },
  }
}
const round = (n) => Math.round(n * 100) / 100

function normShot(x, p) {
  const codes = new Set(p.refs.map((r) => r.code))
  const refs = (x.refs ?? []).filter((c) => codes.has(c))
  const mode = FRAME_MODES.includes(x.frameMode) ? x.frameMode : 'none'
  return {
    id: newShotId(),
    title: String(x.title ?? 'Bloco'),
    summary: String(x.summary ?? ''),
    scene: String(x.scene ?? ''),
    duration: Math.max(2, Math.min(15, Math.round(Number(x.duration) || 10))),
    refs,
    frameMode: mode,
    startImage: mode === 'start_image' ? { prompt: String(x.startImage?.prompt ?? ''), refs: (x.startImage?.refs ?? refs).filter((c) => codes.has(c)) } : undefined,
    continuityNote: String(x.continuityNote ?? ''),
    prompt: String(x.prompt ?? ''),
    audio: !!x.audio,
    dialogue: String(x.dialogue ?? ''),
    postNotes: String(x.postNotes ?? ''),
    status: 'todo',
  }
}

function logLlm(id, what, cost) {
  patchProject(id, (p) => addSpend(p, 'llm', cost ?? 0, what))
  if (cost) recordSpendFor(cost, `studio-llm-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'llm')
}

async function directorAction(id, action, body) {
  const p = loadProject(id)
  const models = await listTextModels().catch(() => [])
  const roles = resolveRoles(models, getSettings())
  const st = { ...getSettings(), model: roles[ROLE_OF[action] ?? 'fast'] }
  const fb = body.feedback || ''
  switch (action) {
    case 'ideas': {
      const r = await director.ideas(p, st, { seed: body.seed })
      logLlm(id, 'Diretor: ideias', r.cost)
      return { ideas: r.data }
    }
    case 'develop': {
      const r = await director.develop(p, st)
      logLlm(id, 'Diretor: logline', r.cost)
      patchProject(id, (q) => {
        if (r.data.title) q.title = r.data.title
        q.idea.logline = r.data.logline ?? q.idea.logline
        q.idea.premise = r.data.premise ?? ''
        if (r.data.tone && !q.idea.tone) q.idea.tone = r.data.tone
        q.idea.warnings = r.data.warnings ?? []
      })
      return {}
    }
    case 'script':
    case 'scriptFinal': {
      const r = await director.script(p, st, { feedback: action === 'scriptFinal' ? `Refine o RASCUNHO abaixo na versão FINAL: mantenha a história e o que funciona, melhore ritmo, imagens, diálogos e a viabilidade em IA.\n\nRASCUNHO:\n${p.script}\n${fb}` : fb })
      logLlm(id, action === 'scriptFinal' ? 'Diretor: roteiro final' : 'Diretor: rascunho do roteiro', r.cost)
      patchProject(id, (q) => {
        q.script = r.data
        q.approved.script = false
      })
      return {}
    }
    case 'scriptReview': {
      const r = await director.scriptReview(p, st)
      logLlm(id, 'Diretor: revisão do roteiro', r.cost)
      patchProject(id, (q) => (q.scriptReview = r.data))
      return {}
    }
    case 'bible': {
      const r = await director.bible(p, st)
      logLlm(id, 'Diretor: bíblia', r.cost)
      patchProject(id, (q) => {
        q.style = { look: String(r.data.style?.look ?? ''), negative: String(r.data.style?.negative ?? '') }
        const old = new Map(q.refs.map((x) => [x.code, x]))
        const fresh = (r.data.refs ?? []).map((x) => {
          const code = String(x.code ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '')
          const prev = old.get(code)
          return {
            code,
            kind: ['character', 'location', 'prop'].includes(x.kind) ? x.kind : 'character',
            name: String(x.name ?? code),
            description: String(x.description ?? ''),
            lock: String(x.lock ?? ''),
            imagePrompt: String(x.imagePrompt ?? ''),
            image: prev?.image,
            baseImage: prev?.baseImage,
          }
        })
        const codes = new Set(fresh.map((x) => x.code))
        q.refs = [...fresh, ...q.refs.filter((x) => !codes.has(x.code) && x.baseImage)]
        q.approved.bible = false
      })
      return {}
    }
    case 'shots': {
      const keep = p.shots.filter((x) => x.status === 'done')
      const r = await director.shots(p, st, { feedback: fb, keep: keep.map((x) => ({ title: x.title, summary: x.summary, frameMode: x.frameMode, duration: x.duration })) })
      logLlm(id, 'Diretor: shot list', r.cost)
      patchProject(id, (q) => {
        const fresh = (r.data.shots ?? []).map((x) => normShot(x, q))
        q.shots = [...q.shots.filter((x) => x.status === 'done'), ...fresh]
        q.shotNotes = r.data.notes ?? ''
        q.approved.shots = false
      })
      return {}
    }
    case 'shotsReview': {
      const r = await director.shotsReview(p, st)
      logLlm(id, 'Diretor: revisão de continuidade', r.cost)
      patchProject(id, (q) => (q.reviewNotes = r.data))
      return {}
    }
    case 'editPlan': {
      const r = await director.editPlan(p, st)
      logLlm(id, 'Editor: plano de montagem', r.cost)
      patchProject(id, (q) => {
        const seen = new Set()
        const clips = (r.data.clips ?? [])
          .filter((c) => q.shots[Number(c.shot) - 1] && !seen.has(Number(c.shot)) && seen.add(Number(c.shot)))
          .map((c) => ({ shot: Number(c.shot), from: Number(c.from) || 0, to: c.to == null ? null : Number(c.to), transition: ['fade', 'dissolve'].includes(c.transition) && q.shots[Number(c.shot) - 1].frameMode !== 'prev_last' ? c.transition : 'cut', transitionSec: Math.min(1.5, Math.max(0.2, Number(c.transitionSec) || 0.6)) }))
        q.shots.forEach((_, i) => !seen.has(i + 1) && clips.push({ shot: i + 1, from: 0, to: null, transition: 'cut', transitionSec: 0.6 }))
        const card = (x) => (x && x.text ? { text: String(x.text), sub: String(x.sub ?? ''), seconds: Math.min(6, Math.max(1.5, Number(x.seconds) || 3)) } : null)
        q.editPlan = { clips, titleCard: card(r.data.titleCard), endCard: card(r.data.endCard), fade: Math.min(2, Math.max(0, Number(r.data.fade ?? 0.6))), music: { mood: String(r.data.music?.mood ?? ''), volume: Number(r.data.music?.volume) || 0.25 }, notes: String(r.data.notes ?? '') }
      })
      return {}
    }
    case 'publish': {
      const r = await director.publish(p, st)
      logLlm(id, 'Diretor: pacote YouTube', r.cost)
      patchProject(id, (q) => {
        q.publish = { ...q.publish, ...r.data, tags: r.data.tags ?? [], trailerPlan: r.data.trailerPlan ?? [], thumbRefs: r.data.thumbRefs ?? [] }
      })
      return {}
    }
    default:
      throw new Error(`ação desconhecida: ${action}`)
  }
}

const EDITABLE_REF = ['name', 'kind', 'description', 'lock', 'imagePrompt']

/** Acha um item ou explica o que faltou (antes dava "Cannot set properties of undefined"). */
function must(list, pred, what) {
  const it = list.find(pred)
  if (!it) throw new Error(`${what} não existe mais (a página pode estar desatualizada: recarregue).`)
  return it
}
const refOf = (p, code) => must(p.refs, (x) => x.code === code, `A referência ${code}`)
const shotOf = (p, sid) => must(p.shots, (x) => x.id === sid, 'Este bloco')

/** Valida a edição de um bloco com as mesmas regras de um bloco novo (≤15 s, modo de quadro conhecido, refs existentes). */
function cleanShotPatch(body, p) {
  const codes = new Set(p.refs.map((r) => r.code))
  const out = {}
  for (const k of EDITABLE_SHOT) {
    if (body[k] === undefined) continue
    const v = body[k]
    if (k === 'duration') out.duration = Math.max(2, Math.min(15, Math.round(Number(v) || 10)))
    else if (k === 'frameMode') {
      if (!FRAME_MODES.includes(v)) throw new Error(`Modo de quadro inicial desconhecido: ${v}`)
      out.frameMode = v
    } else if (k === 'refs') out.refs = (Array.isArray(v) ? v : []).map(String).filter((c) => codes.has(c))
    else if (k === 'startImage') out.startImage = v && typeof v === 'object' ? { prompt: String(v.prompt ?? ''), refs: (Array.isArray(v.refs) ? v.refs : []).map(String).filter((c) => codes.has(c)) } : undefined
    else if (k === 'audio') out.audio = !!v
    else out[k] = String(v ?? '')
  }
  return out
}
const EDITABLE_SHOT = ['title', 'summary', 'scene', 'duration', 'refs', 'frameMode', 'startImage', 'continuityNote', 'prompt', 'audio', 'dialogue', 'postNotes']

function saveDataUrl(id, folder, name, dataUrl) {
  const m = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/s)
  if (!m) throw new Error('arquivo inválido')
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/x-wav': 'wav' }[m[1]] || 'bin'
  return saveAsset(id, folder, `${name}.${ext}`, Buffer.from(m[2], 'base64'))
}

async function outputs(id, what, body) {
  const p = loadProject(id)
  const dir = join(dirOf(id), 'final')
  mkdirSync(dir, { recursive: true })
  const clip = (n) => join(dirOf(id), p.shots[n - 1]?.clip ?? '__none__')
  if (what === 'film') {
    const missing = p.shots.map((x, i) => (x.clip && existsSync(join(dirOf(id), x.clip)) ? null : i + 1)).filter(Boolean)
    if (!p.shots.length || missing.length) throw new Error(`Faltam vídeos dos blocos: ${missing.join(', ') || 'nenhum bloco'}.`)
    const music = p.outputs.music && existsSync(join(dirOf(id), p.outputs.music)) ? join(dirOf(id), p.outputs.music) : undefined
    const plan = p.editPlan ?? { clips: p.shots.map((_, i) => ({ shot: i + 1, from: 0, to: null, transition: 'cut', transitionSec: 0.6 })), fade: 0.6, music: { volume: 0.25 } }
    const items = []
    const cardFile = (key, data) => {
      if (!data) return null
      const rel = saveDataUrl(id, 'final/cards', key, data)
      return join(dirOf(id), rel)
    }
    const tc = plan.titleCard && body.cards?.title ? cardFile('title', body.cards.title) : null
    if (tc) items.push({ image: tc, seconds: plan.titleCard.seconds, transition: 'cut' })
    for (const c of plan.clips) items.push({ file: clip(c.shot), from: c.from || 0, to: c.to ?? undefined, transition: items.length ? c.transition : 'cut', tsec: c.transitionSec })
    const ec = plan.endCard && body.cards?.end ? cardFile('end', body.cards.end) : null
    if (ec) items.push({ image: ec, seconds: plan.endCard.seconds, transition: 'dissolve', tsec: 0.8 })
    const out = join(dir, 'filme.mp4')
    const r = await assemblePlan(items, out, { aspect: p.idea.aspect, resolution: body.resolution || '720p', fade: Number(body.fade ?? plan.fade ?? 0.6), music, musicVolume: Number(body.musicVolume ?? plan.music?.volume ?? 0.25) })
    patchProject(id, (q) => (q.outputs.film = { file: 'final/filme.mp4', duration: r.duration, at: Date.now() }))
  } else if (what === 'trailer') {
    const plan = p.publish.trailerPlan ?? []
    if (!plan.length) throw new Error('Peça primeiro o pacote do YouTube ao Diretor: ele escolhe os cortes do trailer.')
    const segs = []
    for (const c of plan) {
      const file = clip(Number(c.shot))
      if (!existsSync(file)) throw new Error(`O bloco ${c.shot} do plano do trailer não tem vídeo.`)
      const d = (await probe(file)).duration
      const from = Math.max(0, Math.min(Number(c.from) || 0, d - 0.5))
      segs.push({ file, from, to: Math.min(d, Math.max(from + 0.5, Number(c.to) || from + 2)) })
    }
    const out = join(dir, 'trailer.mp4')
    const r = await assemble(segs, out, { aspect: p.idea.aspect, resolution: '720p', fade: 0.3 })
    patchProject(id, (q) => (q.outputs.trailer = { file: 'final/trailer.mp4', duration: r.duration, at: Date.now() }))
  } else if (what === 'thumb') {
    const s = getSettings()
    assertBudget(p, s.imageCostUsd)
    const refs = (p.publish.thumbRefs ?? []).map((c) => p.refs.find((r) => r.code === c)).filter((r) => r?.image)
    const prompt = `${body.prompt || p.publish.thumbPrompt}\nYouTube thumbnail, 16:9, bold composition, high contrast, subject large and readable on a small screen. No text, no logos, no watermark. Keep character faces identical to the reference images.`
    const img = await generateImage({ prompt, refPaths: refs.map((r) => join(dirOf(id), r.image)), aspect: '16:9', settings: s })
    const raw = saveAsset(id, 'frames', `thumb-raw.${img.ext}`, img.buffer)
    await toThumbnail(join(dirOf(id), raw), join(dir, 'thumbnail.jpg'))
    const usd = img.cost ?? s.imageCostUsd
    patchProject(id, (q) => {
      q.outputs.thumb = { file: 'final/thumbnail.jpg', at: Date.now() }
      addSpend(q, 'image', usd, 'Thumbnail')
    })
    recordSpendFor(usd, `studio-thumb-${id}-${Date.now()}`, s.imageProvider)
  } else if (what === 'youtube') {
    const y = p.publish
    const txt = `TÍTULO\n${y.youtubeTitle}\n\nDESCRIÇÃO\n${y.description}\n\nTAGS\n${(y.tags ?? []).join(', ')}\n\nHASHTAGS\n${y.hashtags}\n\nCOMENTÁRIO FIXADO\n${y.pinnedComment}\n`
    writeFileSync(join(dir, 'youtube.txt'), txt)
    patchProject(id, (q) => (q.outputs.youtube = { file: 'final/youtube.txt', at: Date.now() }))
  } else throw new Error('saída desconhecida')
}

const MIME = { '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg' }

function serveFile(req, res, id, rel, download) {
  const file = safePath(id, rel)
  if (!existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: 'arquivo não encontrado' })
  return sendFile(req, res, file, { contentType: MIME[extname(file).toLowerCase()] || 'application/octet-stream', download })
}

/** Devolve true se tratou a requisição. */
export async function handle(req, res, url) {
  const path = url.pathname.replace(/^\/local-api\/studio\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const m = req.method
  try {
    if (path[0] === 'settings') {
      if (m === 'POST') {
        const b = await readBody(req)
        if (typeof b.geminiKey === 'string') writeEnvValue('GEMINI_API_KEY', b.geminiKey.trim() || undefined)
        saveSettings(b)
      }
      return json(res, 200, { settings: getSettings(), hasGeminiKey: hasGeminiKey() })
    }
    if (path[0] === 'models' && m === 'GET') {
      const models = await listTextModels(true)
      return json(res, 200, { models: models.sort((a, b) => b.created - a.created), featured: describeText(models), picks: picks(models), roles: resolveRoles(models, getSettings()) })
    }
    if (path[0] === 'video-models' && m === 'GET') {
      await loadVideoModels(url.searchParams.has('refresh'))
      return json(res, 200, { models: describeModels(cachedModels(), getSettings().videoModel) })
    }
    await loadVideoModels()
    if (path[0] !== 'projects') return json(res, 404, { error: 'rota desconhecida' })

    if (path.length === 1) {
      if (m === 'GET') return json(res, 200, listProjects())
      if (m === 'POST') {
        const b = await readBody(req)
        return json(res, 200, view(createProject({ title: String(b.title || 'Novo curta') })))
      }
    }
    const id = path[1]
    const sub = path[2]
    if (!sub) {
      if (m === 'GET') return json(res, 200, view(loadProject(id)))
      if (m === 'DELETE') {
        if (isActive(id)) throw new Error('Há uma geração em andamento. Pause antes de apagar.')
        deleteProject(id)
        return json(res, 200, { ok: true })
      }
    }
    if (sub === 'file' && m === 'GET') return serveFile(req, res, id, url.searchParams.get('p') || '', url.searchParams.has('download'))

    const body = m === 'GET' ? {} : await readBody(req)
    const busy = () => {
      if (isActive(id)) throw new Error('Há uma geração em andamento neste projeto. Pause primeiro.')
    }

    if (sub === 'fields' && m === 'PUT') {
      patchProject(id, (p) => {
        if (typeof body.title === 'string') p.title = body.title
        if (body.idea) p.idea = { ...p.idea, ...body.idea }
        if (typeof body.script === 'string') p.script = body.script
        if (body.style) p.style = { ...p.style, ...body.style }
        if (body.approved) p.approved = { ...p.approved, ...body.approved }
        if (body.publish) p.publish = { ...p.publish, ...body.publish }
        if (body.editPlan) p.editPlan = body.editPlan
      })
    } else if (sub === 'director' && m === 'POST') {
      busy()
      const out = await directorAction(id, path[3], body)
      return json(res, 200, { ...out, project: view(loadProject(id)) })
    } else if (sub === 'refs') {
      const code = path[3]
      const act = path[4]
      if (!code && m === 'POST') {
        patchProject(id, (p) => {
          const c = String(body.code || 'NOVO').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'NOVO'
          if (p.refs.some((r) => r.code === c)) throw new Error(`Já existe uma referência ${c}.`)
          p.refs.push({ code: c, kind: body.kind || 'character', name: body.name || c, description: '', lock: '', imagePrompt: '' })
        })
      } else if (code && !act && m === 'PUT') {
        patchProject(id, (p) => {
          const r = refOf(p, code)
          for (const k of EDITABLE_REF) if (body[k] !== undefined) r[k] = k === 'kind' ? (['character', 'location', 'prop'].includes(body.kind) ? body.kind : r.kind) : String(body[k] ?? '')
        })
      } else if (code && !act && m === 'DELETE') {
        busy()
        patchProject(id, (p) => {
          p.refs = p.refs.filter((x) => x.code !== code)
          for (const s of p.shots) s.refs = s.refs.filter((c) => c !== code)
        })
      } else if (code && act === 'upload' && m === 'POST') {
        const as = body.as === 'base' ? 'baseImage' : 'image'
        refOf(loadProject(id), code)
        const rel = saveDataUrl(id, 'assets', `${code}-${as}-${Date.now().toString(36)}`, body.dataUrl)
        patchProject(id, (p) => (refOf(p, code)[as] = rel))
      } else if (code && act === 'generate' && m === 'POST') {
        busy()
        await genRefImage(id, code)
      } else if (code && act === 'clear' && m === 'POST') {
        patchProject(id, (p) => delete refOf(p, code).image)
      } else return json(res, 404, { error: 'rota desconhecida' })
    } else if (sub === 'shots') {
      const sid = path[3]
      const act = path[4]
      if (!sid && m === 'POST') {
        patchProject(id, (p) => p.shots.push(normShot({ title: 'Novo bloco', duration: 10, frameMode: 'none', ...body }, p)))
      } else if (sid === 'reorder' && m === 'POST') {
        busy()
        patchProject(id, (p) => {
          const by = new Map(p.shots.map((s) => [s.id, s]))
          const ids = Array.isArray(body.ids) ? body.ids : []
          const next = ids.map((x) => by.get(x)).filter(Boolean)
          // blocos que não vieram na lista vão para o fim (nunca some um bloco já pago por um pedido incompleto)
          p.shots = [...next, ...p.shots.filter((x) => !next.includes(x))]
        })
      } else if (sid && !act && m === 'PUT') {
        patchProject(id, (p) => {
          const s = shotOf(p, sid)
          Object.assign(s, cleanShotPatch(body, p))
          if (body.frameMode && body.frameMode !== 'start_image') delete s.startFrame
        })
      } else if (sid && !act && m === 'DELETE') {
        busy()
        patchProject(id, (p) => (p.shots = p.shots.filter((x) => x.id !== sid)))
      } else if (sid && act === 'start-frame' && m === 'POST') {
        busy()
        await genStartFrame(id, sid)
      } else if (sid && act === 'upload-start' && m === 'POST') {
        shotOf(loadProject(id), sid)
        const rel = saveDataUrl(id, 'frames', `${sid}-start-up-${Date.now().toString(36)}`, body.dataUrl)
        patchProject(id, (p) => Object.assign(shotOf(p, sid), { startFrame: rel, startStatus: 'done' }))
      } else return json(res, 404, { error: 'rota desconhecida' })
    } else if (sub === 'budget' && m === 'POST') {
      busy()
      patchProject(id, (p) => {
        const limit = Number(body.limit)
        if (!(limit > 0)) throw new Error('Informe um orçamento maior que zero.')
        if (limit > 200) throw new Error('Por segurança o orçamento por projeto vai até US$ 200.')
        p.budget = {
          ...p.budget,
          limit,
          approvedAt: Date.now(),
          resolution: ['480p', '720p', '1080p'].includes(body.resolution) ? body.resolution : p.budget.resolution,
          audio: body.audio !== false,
          reviewFirst: body.reviewFirst !== false,
          reviewEach: !!body.reviewEach,
        }
      })
    } else if (sub === 'run' && m === 'POST') {
      const task = body.task === 'images' ? 'images' : 'videos'
      start(id, task, { redoShot: body.redoShot })
    } else if (sub === 'pause' && m === 'POST') {
      pause(id)
    } else if (sub === 'music' && m === 'POST') {
      const rel = saveDataUrl(id, 'assets', `music-${Date.now().toString(36)}`, body.dataUrl)
      patchProject(id, (p) => (p.outputs.music = rel))
    } else if (sub === 'make' && m === 'POST') {
      busy()
      await outputs(id, path[3], body)
    } else return json(res, 404, { error: 'rota desconhecida' })

    return json(res, 200, view(loadProject(id)))
  } catch (e) {
    return json(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
}

export { saveProject }
