import { z } from 'zod'
import { createHash } from 'node:crypto'
import { allowedDurations } from './continuity.mjs'
import { cachedModels, findModel, priceFor, fit } from './videoModels.mjs'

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
  if (!result.success) throw new Error('Lote de planos inválido. Confira o modelo ou crie os planos manualmente. Nenhum plano foi substituído.')
  return result.data
}

export function directFrame(shot, previous, spec) {
  let mode=shot.frameMode
  const last=previous.at(-1)
  const key=s=>String(s??'').trim().toLowerCase()
  const chained=previous.length>=3 && previous.slice(-3).every(x=>x.frameMode==='prev_last')
  const invalid=mode==='prev_last' && (!last || !key(shot.scene) || key(shot.scene)!==key(last.scene) || chained)
  let reason=''
  if(spec && !spec.frames?.includes('first_frame') && mode!=='none'){
    mode='none'
    reason='O modelo de vídeo não aceita quadro inicial.'
  }else if(invalid || (mode==='none' && spec?.refImages===0 && spec.frames?.includes('first_frame') && shot.refs.length)){
    mode=shot.startImage?.prompt?.trim() || (shot.refs.length && spec?.refImages===0) ? 'start_image':'none'
    reason=mode==='none'?'Corte independente sem herdar o quadro anterior.':'Reancorar a composição com as referências do plano.'
  }
  if(reason){
    shot.frameMode=mode
    shot.continuityNote=reason
    shot.prompt=shot.prompt.replace(/^Continue from the first frame\.\s*/i,'')||shot.prompt
    if(mode==='start_image'&&!shot.startImage?.prompt?.trim())shot.startImage={prompt:shot.summary||shot.title,refs:shot.refs}
    if(mode!=='start_image')delete shot.startImage
  }
  return shot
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

// 0.9.0 guardava o lote de IA fora da lista exibida. Só troca cartões
// reconhecidamente automáticos e intactos. Edições e arquivos têm prioridade.
export function recoverPlan(p, model) {
  const old = p.pendingPlan
  let changed = false
  for (const s of p.shots)
    if (s.localStill) {
      delete s.localStill
      if (!s.clip) {
        p.budget.approvedAt = null
        p.shotNotes = 'Revise os planos importados antes de aprovar geração paga.'
      }
      changed = true
    }
  const untouched =
    p.shotNotes?.startsWith('Rascunho local sem IA.') &&
    p.shots.every(
      (s, i) =>
        s.origin !== 'manual' &&
        s.status === 'todo' &&
        !s.jobId &&
        !s.clip &&
        !s.uncertain &&
        !s.startFrame &&
        !s.takes?.length &&
        !s.thread?.length &&
        !s.dialogue &&
        !s.postNotes &&
        !s.continuityNote &&
        !s.scene &&
        s.frameMode === 'none' &&
        s.title === 'Plano ' + (i + 1) &&
        s.prompt.includes(s.summary) &&
        s.prompt.endsWith('Natural motion, stable framing, precise gestures and consistent screen direction.'),
    )
  if (old?.shots?.length && (untouched || !p.shots.length) && old.hash === fingerprint(p, model, old.feedback ?? '')) {
    p.shots = old.shots
    p.shotNotes = old.notes || ''
    p.continuation = { feedback: old.feedback ?? '' }
    delete p.pendingPlan
    p.approved.shots = false
    return true
  }
  if (untouched && !old && p.shots.length && p.shots.every((x) => x.summary === p.idea.text.trim() && !x.refs.length)) {
    p.shots = []
    p.shotNotes = ''
    p.approved.shots = false
    changed = true
  }
  return changed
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
  return { options, price: priceFor(model, f.resolution, f.duration) }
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
