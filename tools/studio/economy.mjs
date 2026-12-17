import { z } from 'zod'
import { createHash } from 'node:crypto'
import { allowedDurations } from './continuity.mjs'
import { cachedModels, findModel, priceFor, fit } from './videoModels.mjs'
import { run, extractBestLastFrame } from './edit.mjs'
import { newId, safePath } from './project.mjs'

const block = z
  .object({
    prompt: z.string().trim().min(1),
    duration: z.coerce.number().positive().finite(),
    refs: z.array(z.string()).optional(),
    frameMode: z.enum(['none', 'start_image', 'prev_last']).optional(),
  })
  .passthrough()
export function batchData(data) {
  const result = z
    .object({ shots: z.array(block).min(1).max(12), more: z.boolean().default(false), notes: z.string().optional() })
    .safeParse(Array.isArray(data) ? { shots: data } : data)
  if (!result.success) throw new Error('Lote de planos inválido. Confira o modelo ou use o rascunho local. Nenhum plano foi substituído.')
  return result.data
}

export function fingerprint(p, model, feedback) {
  return createHash('sha256')
    .update(JSON.stringify([p.idea, p.script, p.style, p.memory, p.refs, p.shots, model, feedback]))
    .digest('hex')
}

// Minimiza primeiro o desvio da duração e depois a quantidade de clipes.
export function splitTime(seconds, spec) {
  const choices = allowedDurations(spec).filter((x) => Number.isInteger(x) && x > 0)
  if (!choices.length) return splitTime(seconds, undefined)
  const n = Math.min(3600, Math.max(1, Math.round(seconds)))
  const dp = [0],
    last = []
  for (let t = 1; t <= n + Math.max(...choices); t++) {
    dp[t] = Infinity
    for (const d of choices)
      if (dp[t - d] + 1 < dp[t]) {
        dp[t] = dp[t - d] + 1
        last[t] = d
      }
  }
  const result = []
  let t = last
    .map((_, i) => i)
    .filter(Boolean)
    .sort((a, b) => Math.abs(a - n) - Math.abs(b - n) || a - b)[0]
  while (t) {
    result.push(last[t])
    t -= last[t]
  }
  return result.reverse()
}

export function localPlan(p, spec, keep) {
  const text = p.script.trim() || p.idea.text.trim()
  if (!text) throw new Error('Escreva a ideia ou o roteiro primeiro.')
  const remaining = p.idea.targetSeconds - keep.reduce((a, b) => a + b.duration, 0)
  if (remaining <= 0 || keep.length) throw new Error('Há vídeos enviados. Para preservar a sequência, use o planejamento manual.')
  const times = splitTime(remaining, spec)
  const parts = text.split(/\n+|(?<=[.!?])\s+/).filter(Boolean)
  return times.map((duration, i) => {
    const begin = Math.floor((i * parts.length) / times.length)
    const end = Math.floor(((i + 1) * parts.length) / times.length)
    const summary = parts
      .slice(begin, Math.max(begin + 1, end))
      .join(' ')
      .slice(0, 900)
    const refs = p.refs
      .filter((r) => r.image && (summary.toLowerCase().includes(r.name.toLowerCase()) || summary.includes('[[' + r.code + ']]')))
      .map((r) => r.code)
    const angle = ['Wide establishing shot', 'Medium tracking shot', 'Close-up reaction', 'Over the shoulder'][i % 4]
    return {
      title: 'Plano ' + (i + 1),
      summary,
      refs,
      duration,
      frameMode: 'none',
      prompt:
        'Shot 1 [0-' +
        duration +
        's] ' +
        angle +
        '. ' +
        summary +
        ' Keep the same wardrobe and lighting. Natural motion, stable framing, precise gestures and consistent screen direction.',
      audio: p.idea.language !== 'none' && !!spec?.audio,
    }
  })
}

export function offers(p, s, defaultId) {
  const options = cachedModels()
    .filter(
      (m) =>
        (!m.aspects?.length || m.aspects.includes(p.idea.aspect)) &&
        (!s.audio || m.audio) &&
        (s.frameMode === 'none' || m.frames.includes('first_frame')) &&
        (m.refImages == null || m.refImages >= s.refs.length) &&
        allowedDurations(m).includes(s.duration),
    )
    .map((m) => {
      const f = fit(m, { duration: s.duration, resolution: p.budget.resolution })
      return { id: m.id, resolution: f.resolution, cost: priceFor(m.id, f.resolution, s.duration) }
    })
    .filter((x) => x.cost != null)
    .sort((a, b) => a.cost - b.cost)
  const model = s.videoModel || defaultId
  const f = fit(findModel(model), { duration: s.duration, resolution: p.budget.resolution })
  return { options, price: s.localStill ? 0 : priceFor(model, f.resolution, f.duration) }
}

const fields = [
  'jobId',
  'clip',
  'lastFrame',
  'clipAt',
  'lastFrameAt',
  'clipDuration',
  'cost',
  'seed',
  'resolvedPrompt',
  'model',
  'resolution',
  'estimate',
  'analysis',
  'warnings',
  'quality',
]
export function remember(s) {
  if (!s.clip) return
  s.takes ??= []
  if (!s.takes.some((t) => t.clip === s.clip)) s.takes.push(Object.fromEntries(fields.map((k) => [k, s[k]])))
}
export function restore(p, s, clip) {
  const take = s.takes?.find((t) => t.clip === clip)
  if (!take || s.uncertain || s.status === 'running' || (s.status === 'error' && s.jobId && !s.jobFailed))
    throw new Error('Versão indisponível ou envio em andamento.')
  remember(s)
  for (const k of fields) s[k] = take[k]
  Object.assign(s, { status: 'done', jobFailed: false, error: '', edited: true, progress: 100 })
  const next = p.shots[p.shots.indexOf(s) + 1]
  if (next?.frameMode === 'prev_last' && next.clip) next.stale = true
  p.approved.edit = false
}
export async function stillClip(p, s) {
  if (!s.startFrame) throw new Error('Envie o quadro inicial para este plano local.')
  const tag = newId(),
    clip = 'clips/' + tag + '.mp4',
    lastFrame = 'frames/' + tag + '.png'
  const [w, h] = p.idea.aspect === '9:16' ? [720, 1280] : [1280, 720]
  const dst = safePath(p.id, clip)
  await run([
    '-i',
    safePath(p.id, s.startFrame),
    '-vf',
    'scale=' +
      w * 2 +
      ':' +
      h * 2 +
      ':force_original_aspect_ratio=increase,crop=' +
      w * 2 +
      ':' +
      h * 2 +
      ",zoompan=z='min(zoom+0.00035,1.12)':d=" +
      s.duration * 24 +
      ':s=' +
      w +
      'x' +
      h +
      ':fps=24,format=yuv420p',
    '-frames:v',
    String(s.duration * 24),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    dst,
  ])
  const last = await extractBestLastFrame(dst, safePath(p.id, lastFrame))
  return {
    clip,
    lastFrame,
    clipDuration: last.duration,
    lastFrameAt: last.at,
    clipAt: Date.now(),
    status: 'done',
    model: 'Local',
    cost: 0,
    progress: 100,
    error: '',
    edited: false,
    stale: false,
    analysis: null,
    jobId: null,
  }
}
