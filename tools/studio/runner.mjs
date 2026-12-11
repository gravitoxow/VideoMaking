// Piloto automático: gera imagens e vídeos em sequência, dentro do orçamento aprovado.
// Regras de segurança (todas valem aqui):
//  - nada é gerado sem orçamento aprovado pelo Gabriel; o total do projeto nunca passa do limite;
//  - continuam valendo o limite diário e por vídeo (tools/spend.mjs) e o bloqueio de pedido duplicado;
//  - NUNCA reenvia sozinho: se algo falha, para e avisa; reenviar só por clique do Gabriel;
//  - se o servidor reiniciar no meio de um vídeo, retoma acompanhando o MESMO job (não paga de novo).
import { join } from 'node:path'
import { OUTPUTS, follow, recordSpendFor, startGeneration } from '../core.mjs'
import { checkBudget } from '../spend.mjs'
import { extractLastFrame } from './edit.mjs'
import { generateImage, refPromptFor } from './images.mjs'
import { addSpend, copyInto, dirOf, fixSpend, loadProject, newId, patchProject, remaining, saveAsset, setRun } from './project.mjs'
import { getSettings } from './settings.mjs'
import { findModel, fit, loadVideoModels, priceFor } from './videoModels.mjs'

const active = new Map() // id -> { pause: boolean, task: string }

export const isActive = (id) => active.has(id)

export function pause(id) {
  const a = active.get(id)
  if (a) a.pause = true
}

class Stop extends Error {}

function abs(id, rel) {
  return join(dirOf(id), rel)
}

export function assertBudget(p, usd) {
  if (!p.budget.approvedAt || !(p.budget.limit > 0)) throw new Error('Aprove o orçamento do projeto antes de gerar (etapas Imagens ou Vídeos).')
  if (usd == null) throw new Error('Não sei o preço deste modelo; por segurança não gero sem estimativa.')
  checkBudget(usd)
  if (usd > remaining(p) + 1e-9) throw new Error(`Faltam créditos no orçamento do projeto: restam $${remaining(p).toFixed(2)} e este item custa ~$${usd.toFixed(2)}. Aumente o orçamento para continuar.`)
}

function setItem(id, kind, key, patch) {
  patchProject(id, (p) => {
    const list = kind === 'ref' ? p.refs : p.shots
    const it = list.find((x) => (kind === 'ref' ? x.code : x.id) === key)
    if (it) Object.assign(it, patch)
  })
}

// ---------------- imagens ----------------

export async function genRefImage(id, code) {
  const p = loadProject(id)
  const r = p.refs.find((x) => x.code === code)
  if (!r) throw new Error(`Referência ${code} não existe.`)
  const s = getSettings()
  assertBudget(p, s.imageCostUsd)
  setItem(id, 'ref', code, { status: 'running', error: '' })
  try {
    const aspect = r.kind === 'location' ? p.idea.aspect : '1:1'
    const img = await generateImage({ prompt: refPromptFor(r, p), refPaths: r.baseImage ? [abs(id, r.baseImage)] : [], aspect, settings: s })
    const rel = saveAsset(id, 'assets', `${code}-${Date.now().toString(36)}.${img.ext}`, img.buffer)
    patchProject(id, (q) => {
      const x = q.refs.find((y) => y.code === code)
      Object.assign(x, { image: rel, status: 'done', error: '' })
      const usd = img.cost ?? s.imageCostUsd
      addSpend(q, 'image', usd, `Imagem ${code}`)
      recordSpendFor(usd, `studio-img-${id}-${code}-${Date.now()}`, s.imageProvider)
    })
  } catch (e) {
    setItem(id, 'ref', code, { status: 'error', error: e.message })
    throw e
  }
}

function numbered(codes, p) {
  return codes.map((c) => p.refs.find((r) => r.code === c)).filter((r) => r?.image)
}

export async function genStartFrame(id, shotId) {
  let p = loadProject(id)
  const sh = p.shots.find((x) => x.id === shotId)
  const s = getSettings()
  assertBudget(p, s.imageCostUsd)
  const wanted = sh.startImage?.refs?.length ? sh.startImage.refs : sh.refs
  const refs = numbered(wanted, p)
  const missing = wanted.filter((c) => !refs.some((r) => r.code === c))
  if (missing.length) throw new Error(`Faltam as imagens de referência: ${missing.join(', ')}. Gere as imagens antes.`)
  setItem(id, 'shot', shotId, { startStatus: 'running', error: '' })
  try {
    const legend = refs.map((r, i) => `Reference image ${i + 1} is ${r.name} (${r.kind}).`).join(' ')
    const prompt = `${sh.startImage?.prompt || sh.summary}\n${legend} Keep each character's face, hair and clothing exactly identical to their reference image and keep the location identical to its reference. Single cinematic still frame, aspect ratio ${p.idea.aspect}. ${p.style.look}. No text, no subtitles, no watermark.`
    const img = await generateImage({ prompt, refPaths: refs.map((r) => abs(id, r.image)), aspect: p.idea.aspect, settings: s })
    const rel = saveAsset(id, 'frames', `${shotId}-start-${Date.now().toString(36)}.${img.ext}`, img.buffer)
    patchProject(id, (q) => {
      Object.assign(q.shots.find((x) => x.id === shotId), { startFrame: rel, startStatus: 'done' })
      const usd = img.cost ?? s.imageCostUsd
      addSpend(q, 'image', usd, `Quadro inicial: ${sh.title}`)
      recordSpendFor(usd, `studio-start-${id}-${shotId}-${Date.now()}`, s.imageProvider)
    })
  } catch (e) {
    setItem(id, 'shot', shotId, { startStatus: 'error', error: e.message })
    throw e
  }
}

// ---------------- vídeo ----------------

function resolvePrompt(sh, refs, hasFirst, all = []) {
  const idx = new Map(refs.map((r, i) => [r.code, i + 1]))
  const names = new Map(all.map((r) => [r.code, r.name]))
  let t = (sh.prompt || '').replace(/\[\[([A-Z0-9-]+)\]\]/g, (_, c) => (idx.has(c) ? `Image ${idx.get(c)}` : names.get(c) ?? c))
  if (hasFirst && !/^continue from the first frame/i.test(t)) t = `Continue from the first frame. ${t}`
  return t
}

export async function genShot(id, shotId, { redo = false } = {}) {
  let p = loadProject(id)
  const order = p.shots.findIndex((x) => x.id === shotId)
  const sh = p.shots[order]
  if (!sh) throw new Error('Bloco não encontrado.')
  const model = getSettings().videoModel
  await loadVideoModels()
  const spec = findModel(model)
  const fitted = fit(spec, { duration: sh.duration, resolution: p.budget.resolution })
  const res = fitted.resolution
  if (spec?.aspects?.length && !spec.aspects.includes(p.idea.aspect)) throw new Error(`O modelo ${spec.name} não aceita o formato ${p.idea.aspect} (aceita: ${spec.aspects.join(', ')}). Escolha outro modelo de vídeo ou mude o formato na etapa Ideia.`)
  const canFirst = !spec || spec.frames.includes('first_frame')
  const canRefs = !spec || spec.refImages !== 0
  const clipRel = `clips/${String(order + 1).padStart(2, '0')}-${sh.id}.mp4`

  let jobId = redo ? null : sh.jobId
  if (!jobId) {
    // frame inicial
    let first = null
    const warnings = [...fitted.warnings]
    if (sh.frameMode !== 'none' && !canFirst) warnings.push('este modelo não aceita quadro inicial: sem continuidade por quadro')
    else if (sh.frameMode === 'prev_last') {
      const prev = p.shots[order - 1]
      if (!prev || prev.status !== 'done' || !prev.lastFrame) throw new Error(`O bloco ${order + 1} usa o último quadro do anterior, mas o bloco anterior ainda não foi gerado.`)
      first = abs(id, prev.lastFrame)
    } else if (sh.frameMode === 'start_image') {
      if (!sh.startFrame) {
        await genStartFrame(id, shotId)
        p = loadProject(id)
      }
      first = abs(id, p.shots[order].startFrame)
    }
    const all = numbered(sh.refs, p)
    const missing = sh.refs.filter((c) => !all.some((r) => r.code === c))
    if (missing.length) throw new Error(`Faltam imagens de referência: ${missing.join(', ')}.`)
    if (!canRefs && all.length) warnings.push('este modelo não aceita imagens de referência: o rosto depende só do quadro inicial')
    const refs = canRefs ? all.slice(0, spec?.refImages || all.length) : []
    const est = priceFor(model, res, fitted.duration)
    assertBudget(p, est)
    const opts = {
      title: `${p.title} · bloco ${order + 1}`,
      prompt: resolvePrompt(sh, refs, !!first, p.refs),
      model,
      duration: fitted.duration,
      resolution: res,
      estimate: est,
      aspectRatio: p.idea.aspect,
      audio: !!sh.audio && p.budget.audio && (spec?.audio ?? true),
      firstFrame: first,
      references: refs.map((r) => ({ path: abs(id, r.image), kind: 'image' })),
      source: 'studio',
    }
    setItem(id, 'shot', shotId, { status: 'running', error: '', progress: 0, detail: 'enviando', cost: null })
    let r
    try {
      r = await startGeneration(opts, { force: redo })
    } catch (e) {
      setItem(id, 'shot', shotId, { status: 'error', error: e.message })
      throw e
    }
    jobId = r.job?.id ?? r.duplicateOf
    patchProject(id, (q) => {
      const x = q.shots.find((y) => y.id === shotId)
      Object.assign(x, { jobId, seed: r.body?.seed ?? null, resolvedPrompt: opts.prompt, estimate: est, warnings, model })
      if (r.job) addSpend(q, 'video', est, `Bloco ${order + 1}: ${sh.title}`, { key: `shot-${shotId}-${jobId}` })
    })
  } else {
    setItem(id, 'shot', shotId, { status: 'running', error: '', detail: 'retomando' })
  }

  try {
    const rec = await follow(jobId, { title: `${p.title} · bloco ${order + 1}`, prompt: sh.prompt, duration: sh.duration, resolution: res, source: 'studio' }, {
      onProgress: (pr) => setItem(id, 'shot', shotId, { progress: pr.progress ?? 0, detail: String(pr.status ?? '') }),
    })
    const src = rec.path || join(OUTPUTS, rec.file)
    copyInto(id, 'clips', clipRel.split('/')[1], src)
    const lastRel = `frames/${sh.id}-last.png`
    await extractLastFrame(abs(id, clipRel), abs(id, lastRel))
    patchProject(id, (q) => {
      Object.assign(q.shots.find((y) => y.id === shotId), { status: 'done', clip: clipRel, lastFrame: lastRel, cost: rec.cost ?? null, error: '', progress: 100, detail: '' })
      if (rec.cost != null) fixSpend(q, `shot-${shotId}-${jobId}`, rec.cost)
    })
  } catch (e) {
    setItem(id, 'shot', shotId, { status: 'error', error: e.message })
    throw e
  }
}

// ---------------- laço do piloto automático ----------------

function nextStep(p, task) {
  if (task === 'images') {
    const r = p.refs.find((x) => !x.image && x.status !== 'error')
    if (r) return { kind: 'ref', code: r.code, label: `Imagem ${r.code}` }
    const s = p.shots.find((x) => x.frameMode === 'start_image' && !x.startFrame && x.startStatus !== 'error')
    if (s) return { kind: 'start', shotId: s.id, label: `Quadro inicial: ${s.title}` }
    return null
  }
  const i = p.shots.findIndex((x) => x.status !== 'done')
  if (i < 0) return null
  if (p.shots[i].status === 'error' && !p.shots[i].jobId) return { kind: 'blocked', label: `Bloco ${i + 1} falhou` }
  return { kind: 'shot', shotId: p.shots[i].id, n: i + 1, label: `Bloco ${i + 1}: ${p.shots[i].title}` }
}

export function start(id, task, { redoShot } = {}) {
  if (active.has(id)) throw new Error('Já existe uma geração em andamento neste projeto.')
  const st = { pause: false, task }
  active.set(id, st)
  patchProject(id, (p) => setRun(p, 'running', task === 'images' ? 'Gerando imagens' : 'Gerando vídeos', task))
  ;(async () => {
    try {
      if (redoShot) {
        patchProject(id, (p) => setRun(p, 'running', 'Refazendo bloco', task))
        await genShot(id, redoShot, { redo: true })
        patchProject(id, (p) => setRun(p, 'idle', 'Bloco refeito', task))
        return
      }
      for (;;) {
        if (st.pause) throw new Stop('Pausado por você')
        const p = loadProject(id)
        const step = nextStep(p, task)
        if (!step) {
          patchProject(id, (q) => setRun(q, 'done', task === 'images' ? 'Imagens prontas' : 'Todos os blocos prontos', task))
          return
        }
        if (step.kind === 'blocked') throw new Error(`${step.label}. Corrija e use "Refazer bloco" (isso gera de novo e cobra de novo).`)
        patchProject(id, (q) => setRun(q, 'running', step.label, task))
        if (step.kind === 'ref') await genRefImage(id, step.code)
        else if (step.kind === 'start') await genStartFrame(id, step.shotId)
        else {
          await genShot(id, step.shotId)
          const q = loadProject(id)
          const idx = step.n - 1
          if (idx < q.shots.length - 1 && ((q.budget.reviewFirst && !q.budget.firstApproved) || q.budget.reviewEach)) {
            patchProject(id, (z) => {
              z.budget.firstApproved = true
              setRun(z, 'review', `Bloco ${step.n} pronto. Veja o resultado e clique em Continuar se gostou.`, task)
            })
            return
          }
        }
      }
    } catch (e) {
      if (e instanceof Stop) patchProject(id, (q) => setRun(q, 'paused', e.message, task))
      else patchProject(id, (q) => setRun(q, 'error', e.message, task))
    } finally {
      active.delete(id)
    }
  })()
}

/** Ao abrir um projeto cujo piloto "estava rodando" mas o servidor reiniciou, mostra como interrompido. */
export function reconcile(p) {
  if (p.run.state === 'running' && !active.has(p.id)) {
    p.run = { state: 'paused', detail: 'Interrompido (o app foi fechado). Clique em Continuar: o bloco em andamento é retomado sem pagar de novo.', updatedAt: Date.now() }
  }
  return p
}

export const newShotId = () => `s${newId()}`
