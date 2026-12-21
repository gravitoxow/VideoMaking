// Piloto automático: gera imagens e vídeos em sequência, dentro do orçamento aprovado.
// Regras de segurança (todas valem aqui):
//  - nada é gerado sem orçamento aprovado pelo Gabriel; o total do projeto nunca passa do limite;
//  - continuam valendo o limite diário e por vídeo (tools/lib/spend.mjs) e o bloqueio de pedido duplicado;
//  - NUNCA reenvia sozinho: se algo falha, para e avisa; reenviar só por clique do Gabriel;
//  - se o servidor reiniciar no meio de um vídeo, retoma acompanhando o MESMO job (não paga de novo);
//  - (0.5.0) uma operação por projeto por vez: dois cliques, duas janelas ou o piloto + um clique manual não
//    geram (nem cobram) a mesma coisa duas vezes.
import { remember } from './plans.mjs'
import { copyFileSync, existsSync, linkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { OUTPUTS, assertBalance, follow, startGeneration } from '../lib/core.mjs'
import { checkBudget } from '../lib/spend.mjs'
import { buildVideoPrompt, dialogueLines, firstFrameMode } from './continuity.mjs'
import { extractBestLastFrame, probe, sampleFrames } from './edit.mjs'
import { generateImage, refPromptFor } from './images.mjs'
import { langName } from './sound.mjs'
import { addSpend, dirOf, fixSpend, loadProject, newId, patchProject, remaining, saveAsset, setRun } from './project.mjs'
import { frameSettings, getSettings } from './settings.mjs'
import { findModel, fit, loadVideoModels, priceFor } from './videoModels.mjs'

// id -> { kind: 'auto' | 'op', label, pause, task, startedAt }
const active = new Map()

/** O piloto automático está rodando neste projeto? */
export const isActive = (id) => active.get(id)?.kind === 'auto'
/** Qualquer operação (piloto, Diretor, imagem avulsa, montagem) em andamento: devolve o rótulo ou null. */
export const busyLabel = (id) => active.get(id)?.label ?? null

export function pause(id) {
  const a = active.get(id)
  if (a?.kind === 'auto') a.pause = true
}

/**
 * Roda uma operação avulsa (Diretor, imagem, thumbnail, montagem) com a trava do projeto.
 * Recusa se já houver outra: é isso que impede pagar duas vezes por um clique duplo ou duas janelas abertas.
 */
export async function runOp(id, label, fn) {
  const cur = active.get(id)
  if (cur) throw new Error(cur.kind === 'auto' ? 'Há uma geração em andamento neste projeto. Pause primeiro.' : `Espere terminar: ${cur.label}.`)
  active.set(id, { kind: 'op', label, startedAt: Date.now() })
  try {
    return await fn()
  } finally {
    active.delete(id)
  }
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

/** Liga (hard link) em vez de copiar: o clipe aparece na Galeria e no projeto sem ocupar o dobro do disco. */
function linkInto(src, dst) {
  rmSync(dst, { force: true })
  try {
    linkSync(src, dst)
  } catch {
    copyFileSync(src, dst)
  }
}

// ---------------- imagens ----------------

export async function genRefImage(id, code, change = '') {
  const p = loadProject(id)
  const r = p.refs.find((x) => x.code === code)
  if (!r) throw new Error(`Referência ${code} não existe.`)
  const s = getSettings()
  assertBudget(p, s.imageCostUsd)
  setItem(id, 'ref', code, { status: 'running', error: '' })
  try {
    if (change && !r.image) throw new Error('Imagem original indisponível.')
    const aspect = r.kind === 'character' ? '16:9' : r.kind === 'location' ? p.idea.aspect : '1:1'
    const face=r.kind==='character'&&r.baseImage
    const prompt=change ? editPrompt(change)+(face?' Image 1 is the source to edit. Image 2 is the authoritative face reference. Match that person exactly in every view, overriding any conflicting facial features of image 1.':'') : refPromptFor(r,p)
    const refPaths=[...(change?[abs(id,r.image)]:[]),...(r.baseImage?[abs(id,r.baseImage)]:[])]
    const img=await generateImage({projectId:id,label:'Imagem '+code,prompt,refPaths,aspect,settings:s})
    const rel = saveAsset(id, 'assets', `${code}-${Date.now().toString(36)}.${img.ext}`, img.buffer)
    patchProject(id, (q) => {
      const x = q.refs.find((y) => y.code === code)
      Object.assign(x, { image: rel, status: 'done', error: '', imageOutdated: false })
    })
  } catch (e) {
    setItem(id, 'ref', code, { status: 'error', error: e.message })
    throw e
  }
}

function numbered(codes, p) {
  return codes.map((c) => p.refs.find((r) => r.code === c)).filter((r) => r?.image)
}

/** Prompt da imagem de partida: o quadro pedido + quem é cada referência (com a descrição fixa) + o look do filme. */
export function startFramePrompt(sh, refs, p) {
  const legend = refs.map((r, i) => `Reference image ${i + 1} is ${r.name} (${r.kind})${r.lock ? `: ${r.lock.trim().replace(/\.$/, '')}` : ''}.`).join(' ')
  return [
    sh.startImage?.prompt || sh.summary,
    legend,
    p.memory && 'Continuity notes: '+p.memory,
    sh.continuityNote && 'Shot continuity: '+sh.continuityNote,
    'Treat the location reference as a fixed floor plan. Preserve wall openings, furniture positions, scale, distances and prop placement relative to landmarks. Move the camera, never mirror or rearrange the room. Respect occlusion and eyelines. Only move objects explicitly moved by the action. Render each character once, not a sheet.',
    "Keep each character's face, hair, age and clothing exactly identical to their reference image and keep the location identical to its reference.",
    `Single still frame from a film, aspect ratio ${p.idea.aspect}, faces clearly visible, natural poses, sharp focus.`,
    p.style.look ? `Style: ${p.style.look.trim().replace(/\.$/, '')}.` : '',
    'No text, no subtitles, no watermark, no logos.',
  ]
    .filter(Boolean)
    .join('\n')
}

const editPrompt = change => 'Edit the attached image. Preserve identity, layout, style and all details except the requested changes. Return one image. Request: ' + change

export const needsStartFrame = (shot) => shot.frameMode === 'start_image' && !shot.startFrame

export async function genStartFrame(id, shotId, change = '') {
  const p = loadProject(id)
  const sh = p.shots.find((x) => x.id === shotId)
  if (!sh) throw new Error('Plano não encontrado (recarregue a página).')
  // a cena já tem um quadro pronto: ele vai junto para a luz, o cenário e a roupa baterem
  const sibling = sceneAnchor(p, sh)
  const spec=findModel(sh.videoModel||getSettings().videoModel)
  if(spec&&!spec.frames?.includes('first_frame'))throw new Error('Este modelo não usa quadro inicial. Em Planos, selecione Só referências ou troque o modelo de vídeo.')
  const s = frameSettings(getSettings())
  assertBudget(p, s.imageCostUsd)
  const wanted = [...new Set([...(sh.startImage?.refs?.length ? sh.startImage.refs : sh.refs),
    ...sh.refs.filter(code=>p.refs.some(r=>r.code===code && (['location','prop'].includes(r.kind)||r.baseImage)))])]
  const refs = numbered(wanted, p)
  const missing = wanted.filter((c) => !refs.some((r) => r.code === c))
  if (change && !sh.startFrame) throw new Error('Quadro original indisponível.')
  if (!change && missing.length) throw new Error(`Faltam as imagens de referência: ${missing.join(', ')}. Gere as imagens antes.`)
  setItem(id, 'shot', shotId, { startStatus: 'running', error: '' })
  try {
    const refPaths=change?[abs(id,sh.startFrame)]:refs.map(r=>abs(id,r.image))
    let prompt=change?editPrompt(change):startFramePrompt(sh,refs,p)
    for(const r of refs.filter(x=>x.kind==='character'&&x.baseImage)){
      const n=refPaths.push(abs(id,r.baseImage))
      prompt+='\nImage '+n+' is the authoritative face photo of '+r.name+'. Match this identity over any conflicting text or character sheet. Use only facial features from this photo, never its pose, background or clothing.'
    }
    if(!change&&sibling){
      const n=refPaths.push(abs(id,sibling))
      prompt+='\nImage '+n+' is a frame from another shot of this same scene. Match its light, colour grade, set dressing, wardrobe and weather exactly. Do not copy its framing or poses.'
    }
    const img=await generateImage({projectId:id,label:'Quadro inicial: '+sh.title,prompt,refPaths,aspect:p.idea.aspect,settings:s})
    const rel = saveAsset(id, 'frames', `${shotId}-start-${Date.now().toString(36)}.${img.ext}`, img.buffer)
    patchProject(id, (q) => {
      Object.assign(q.shots.find((x) => x.id === shotId), { startFrame: rel, startStatus: 'done', error: '' })
    })
  } catch (e) {
    setItem(id, 'shot', shotId, { startStatus: 'error', error: e.message })
    throw e
  }
}

// ---------------- vídeo ----------------

const sameScene = (a, b) => !!a?.scene && !!b?.scene && a.scene.trim().toLowerCase() === b.scene.trim().toLowerCase()

/** Quadro mais próximo já pronto da mesma cena (antes do plano; na falta, depois). */
export function sceneAnchor(p, sh) {
  const i = p.shots.indexOf(sh)
  const frameOf = (x) => x.lastFrame || x.startFrame
  for (let k = i - 1; k >= 0 && sameScene(p.shots[k], sh); k--) if (frameOf(p.shots[k])) return frameOf(p.shots[k])
  for (let k = i + 1; k < p.shots.length && sameScene(p.shots[k], sh); k++) if (p.shots[k].startFrame) return p.shots[k].startFrame
  return null
}

/** O que vai ser enviado para um bloco (prompt final, referências, primeiro quadro). Usado também na pré-visualização. */
export function planShot(p, sh, spec) {
  const order = p.shots.indexOf(sh)
  const canFirst = !spec || spec.frames.includes('first_frame')
  const canRefs = !spec || spec.refImages !== 0
  let first = null
  if (sh.frameMode !== 'none' && canFirst) {
    if (sh.frameMode === 'prev_last') first = { kind: 'prev_last', rel: p.shots[order - 1]?.lastFrame ?? null }
    else if (sh.frameMode === 'start_image') first = { kind: 'start_image', rel: sh.startFrame ?? null }
  }
  const all = numbered(sh.refs, p)
  const audio = !!sh.audio && p.budget.audio !== false && (spec?.audio ?? true)
  // vozes de quem fala neste plano, para o modelo de vídeo repetir o mesmo timbre em todos os planos
  const speakers = audio ? [...new Set(dialogueLines(sh.dialogue, p.refs.map((r) => r.code), sh.speaker).map((l) => l.code))] : []
  const canVoice = (spec?.refAudios ?? 0) > 0
  const voiced = canVoice ? speakers.map((c) => p.refs.find((r) => r.code === c)).filter((r) => r?.voiceSample).slice(0, Math.min(3, spec.refAudios)) : []
  const guided = !!first?.rel && canRefs && firstFrameMode(sh, spec, { hasVoice: voiced.length > 0 }) === 'guided'
  const frameOnly = first && !guided && !!spec?.id?.startsWith('alibaba/')
  const limit = Math.max(0, (spec?.refImages || 12) - (guided ? 1 : 0))
  const sent = canRefs && !frameOnly ? all.slice(0, limit) : []
  const voices = frameOnly ? [] : voiced
  const prev = sameScene(p.shots[order - 1], sh) ? p.shots[order - 1] : null
  // corte dentro da mesma cena sem primeiro quadro: o fim do plano anterior vai como referência de luz e cenário
  const anchor = !first && canRefs && prev?.lastFrame && sent.length < limit ? prev.lastFrame : null
  const prompt = buildVideoPrompt(sh, {
    sent, all: p.refs, style: p.style, hasFirst: !!first, citation: spec?.citation, guided, anchor: !!anchor,
    voices: voices.map((r) => r.code), prevState: prev?.endState ?? '', audio, dialogueLang: langName(p.idea.language),
  })
  const references = [
    ...(guided ? [{ rel: first.rel, kind: 'image' }] : []),
    ...sent.map((r) => ({ rel: r.image, kind: 'image' })),
    ...(anchor ? [{ rel: anchor, kind: 'image' }] : []),
    ...voices.map((r) => ({ rel: r.voiceSample, kind: 'audio' })),
  ]
  return { order, first, sent, prompt, canFirst, canRefs, all, guided, anchor, voices, references, audio }
}

export async function genShot(id, shotId, { redo = false, note = '' } = {}) {
  let p = loadProject(id)
  const order = p.shots.findIndex((x) => x.id === shotId)
  const sh = p.shots[order]
  if (!sh) throw new Error('Plano não encontrado.')
  if (!p.budget.approvedAt) throw new Error('Aprove o orçamento antes de gerar com IA.')
  if (redo && sh.jobId && sh.status !== 'done' && !sh.jobFailed && !sh.uncertain)
    throw new Error('Retome a geração pendente antes de refazer este plano.')
  const model = sh.videoModel || getSettings().videoModel
  await loadVideoModels()
  const spec = findModel(model)
  if (sh.videoModel && !spec) throw new Error('Modelo do plano indisponível. Atualize o catálogo.')
  const fitted = fit(spec, { duration: sh.duration, resolution: p.budget.resolution })
  const res = fitted.resolution
  // Grave o vídeo anterior e desvincule seu job na mesma escrita que inicia a
  // tentativa ou registra uma recusa local. Uma queda só pode retomar o novo job.
  const updateAttempt = (patch) => patchProject(id, (q) => {
    const x = q.shots.find((y) => y.id === shotId)
    if (redo || x.jobFailed) {
      if (x.clip) remember(x)
      delete x.jobId
    }
    Object.assign(x, patch)
  })
  const fail = (msg, { uncertain = !!sh.uncertain } = {}) => {
    // Um clipe já pago só deve ser substituído por outro envio explícito.
    updateAttempt({ status: 'error', error: msg, errorAt: Date.now(), uncertain, jobFailed: !!(redo && sh.clip && !uncertain) })
    return new Error(msg)
  }
  if (spec?.aspects?.length && !spec.aspects.includes(p.idea.aspect)) throw fail(`O modelo ${spec.name} não aceita o formato ${p.idea.aspect} (aceita: ${spec.aspects.join(', ')}). Escolha outro modelo de vídeo ou mude o formato na etapa Ideia.`)

  let jobId = redo || sh.jobFailed ? null : sh.jobId
  if (!jobId) {
    const warnings = [...fitted.warnings]
    if (spec&&!spec.frames?.includes('first_frame')&&sh.frameMode!=='none')throw fail('Modelo incompatível com quadro inicial. Selecione Só referências em Planos.')
    if (sh.frameMode === 'prev_last') {
      const prev = p.shots[order - 1]
      if (!prev || prev.status !== 'done' || !prev.lastFrame) throw fail(`O plano ${order + 1} usa o último quadro do anterior, mas o plano anterior ainda não foi gerado.`)
    } else if (needsStartFrame(sh)) {
      await genStartFrame(id, shotId)
      p = loadProject(id)
    }
    const cur = p.shots[order]
    const plan = planShot(p, cur, spec)
    if (cur.frameMode !== 'none' && !plan.canFirst) warnings.push('este modelo não aceita quadro inicial: sem continuidade por quadro')
    const missing = cur.refs.filter((c) => !plan.all.some((r) => r.code === c))
    if (missing.length) throw fail(`Faltam imagens de referência: ${missing.join(', ')}.`)
    if (!plan.canRefs && plan.all.length) warnings.push('este modelo não aceita imagens de referência: o rosto depende só do quadro inicial')
    const est = priceFor(model, res, fitted.duration)
    try {
      assertBudget(p, est)
    } catch (e) {
      throw fail(e.message)
    }
    const opts = {
      title: `${p.title} · plano ${order + 1}`,
      prompt: note ? `${plan.prompt}\n${note}` : plan.prompt,
      model,
      duration: fitted.duration,
      resolution: res,
      estimate: est,
      aspectRatio: p.idea.aspect,
      audio: plan.audio,
      firstFrame: plan.first?.rel && !plan.guided ? abs(id, plan.first.rel) : null,
      references: plan.references.map((r) => ({ path: abs(id, r.rel), kind: r.kind })),
      source: 'studio',
    }
    updateAttempt({ status: 'running', error: '', progress: 0, detail: 'enviando', uncertain: false, jobFailed: false })
    let r
    try {
      r = await startGeneration(opts, { force: redo })
    } catch (e) {
      // e.status = a OpenRouter respondeu com erro: nada foi criado nem cobrado.
      // Sem status (a conexão caiu no envio): o job PODE ter sido criado. Nunca tentamos de novo sozinhos.
      throw fail(e.status ? e.message : `A conexão caiu durante o envio do plano ${order + 1}. O vídeo pode ter sido criado e cobrado: confira em openrouter.ai/activity antes de tentar de novo.`, { uncertain: !e.status })
    }
    jobId = r.job?.id ?? r.duplicateOf
    patchProject(id, (q) => {
      const x = q.shots.find((y) => y.id === shotId)
      Object.assign(x, { jobId, cost: null, seed: r.body?.seed ?? null, resolvedPrompt: opts.prompt, guided: plan.guided, estimate: est, warnings, model, resolution: res })
      if (r.job) addSpend(q, 'video', est, `Plano ${order + 1}: ${sh.title}`, { key: `shot-${shotId}-${jobId}`,model,stage:'video',estimated:true })
    })
  } else {
    setItem(id, 'shot', shotId, { status: 'running', error: '', detail: 'retomando' })
  }

  try {
    const rec = await follow(jobId, { title: `${p.title} · plano ${order + 1}`, prompt: sh.prompt, duration: sh.duration, resolution: res, source: 'studio' }, {
      onProgress: (pr) => setItem(id, 'shot', shotId, { progress: pr.progress ?? 0, detail: String(pr.status ?? '') }),
    })
    const src = rec.path || join(OUTPUTS, rec.file)
    const tag = String(jobId).replace(/[^A-Za-z0-9]/g, '').slice(-10) || Date.now().toString(36)
    const clipRel = `clips/${String(order + 1).padStart(2, '0')}-${sh.id}-${tag}.mp4`
    linkInto(src, abs(id, clipRel))
    const lastRel = `frames/${sh.id}-last-${tag}.png`
    const last = await extractBestLastFrame(abs(id, clipRel), abs(id, lastRel))
    const media = await probe(abs(id,clipRel))
    if (!media.duration) throw new Error('Clipe sem duração legível. Retome o download antes de refazer.')
    const quality=[]
    if(Math.abs(media.duration-sh.duration)>0.6) quality.push('Duração recebida '+media.duration+'s, planejada '+sh.duration+'s.')
    if(sh.audio && p.budget.audio && !media.hasAudio) quality.push('O clipe veio sem faixa de áudio. Confira as falas.')
    patchProject(id, (q) => {
      const x = q.shots.find((y) => y.id === shotId)
      if (!x) return
      const prevLast = x.lastFrame
      Object.assign(x, { status: 'done', warnings:[...new Set([...(x.warnings??[]),...quality])], quality, analysis:null, review:null, clip: clipRel, clipAt: Date.now(), lastFrame: lastRel, lastFrameAt: last.at, clipDuration: last.duration, cost: rec.cost ?? null, error: '', progress: 100, detail: '', stale: false, edited: false, uncertain: false, jobFailed: false })
      if (rec.cost != null) fixSpend(q, `shot-${shotId}-${jobId}`, rec.cost)
      // refazer um bloco muda o último quadro dele: os blocos seguintes encadeados (já gerados) não casam mais
      if (prevLast && prevLast !== lastRel) {
        const i = q.shots.indexOf(x)
        for (let k = i + 1; k < q.shots.length && q.shots[k].frameMode === 'prev_last'; k++) {
          if (q.shots[k].status === 'done') q.shots[k].stale = true
          break // só o vizinho direto usa este quadro; os de depois dependem do vizinho
        }
      }
    })
  } catch (e) {
    // terminal = o provedor encerrou o job (falhou, cancelou, expirou): "Continuar" não adianta, só "Refazer".
    setItem(id, 'shot', shotId, { status: 'error', error: e.message, errorAt: Date.now(), jobFailed: !!e.terminal })
    throw e
  }
}

// ---------------- laço do piloto automático ----------------

function nextStep(p, task, startedAt, refsOnly) {
  if (task === 'images') {
    const r = p.refs.find((x) => !x.image && (x.status !== 'error' || (x.errorAt ?? 0) < startedAt))
    if (r) return { kind: 'ref', code: r.code, label: `Imagem ${r.code}` }
    if(refsOnly)return null
    const s = p.shots.find((x) => needsStartFrame(x) && (x.startStatus !== 'error' || (x.errorAt ?? 0) < startedAt))
    if (s) return { kind: 'start', shotId: s.id, label: `Quadro inicial: ${s.title}` }
    return null
  }
  const i = p.shots.findIndex((x) => x.status !== 'done')
  if (i < 0) return null
  const s = p.shots[i]
  if (s.status === 'error') {
    if (s.uncertain) return { kind: 'blocked', label: `Plano ${i + 1}: a conexão caiu no envio. Confira em openrouter.ai/activity e use "Refazer" só se o vídeo não estiver lá` }
    if (s.jobFailed) return { kind: 'blocked', label: `Plano ${i + 1}: o provedor não conseguiu gerar (${s.error}). Ajuste o prompt e clique em "Refazer"` }
    // erro antes de enviar (orçamento, imagem faltando…): só tenta de novo se você clicou depois do erro
    if (!s.jobId && (s.errorAt ?? 0) >= startedAt) return { kind: 'blocked', label: `Plano ${i + 1} falhou: ${s.error}` }
  }
  return { kind: 'shot', shotId: s.id, n: i + 1, label: `Plano ${i + 1}: ${s.title}` }
}

/**
 * Supervisor visual: olha o clipe pronto antes de pagar o próximo. Falha do supervisor nunca derruba a produção.
 * judge(p, shot, images) vem de actions.mjs (é uma chamada do Diretor).
 */
let judge = null
export const setSupervisor = (fn) => (judge = fn)

export async function superviseShot(id, shotId) {
  const p = loadProject(id)
  const sh = p.shots.find((x) => x.id === shotId)
  if (!judge || !sh?.clip) return null
  const tmp = []
  try {
    const images = []
    for (const r of numbered(sh.refs, p).slice(0, 4)) images.push({ label: `REFERÊNCIA ${r.code} (${r.kind})`, src: abs(id, r.image) })
    const prev = p.shots[p.shots.indexOf(sh) - 1]
    if (sameScene(prev, sh) && prev.lastFrame) images.push({ label: 'FIM DO PLANO ANTERIOR', src: abs(id, prev.lastFrame) })
    const small = await sampleFrames(abs(id, sh.clip), images, abs(id, 'frames'), sh.clipDuration || sh.duration)
    tmp.push(...small.map((x) => x.file))
    const review = { ...(await judge(p, sh, small)), clip: sh.clip, at: Date.now() }
    setItem(id, 'shot', shotId, { review })
    return review
  } catch (e) {
    setItem(id, 'shot', shotId, { review: null, warnings: [...new Set([...(sh.warnings ?? []), `Supervisor não avaliou este clipe: ${e.message}`])] })
    return null
  } finally {
    for (const f of tmp) rmSync(f, { force: true })
  }
}

/** Toda produção automática passa por aqui: trava do projeto, orçamento aprovado e registro do estado ao terminar. */
export function runAuto(id, task, label, body) {
  const cur = active.get(id)
  if (cur) throw new Error(cur.kind === 'auto' ? 'Já existe uma geração em andamento neste projeto.' : `Espere terminar: ${cur.label}.`)
  // sem orçamento aprovado nem começa (antes o piloto ligava e só parava no primeiro item)
  const p0 = loadProject(id)
  if (!p0.budget.approvedAt || !(p0.budget.limit > 0)) throw new Error('Aprove o orçamento do projeto antes de gerar (etapas Imagens ou Vídeos).')
  const st = { kind: 'auto', pause: false, task, label, startedAt: Date.now() }
  active.set(id, st)
  patchProject(id, (p) => setRun(p, 'running', label, task))
  void (async () => {
    try {
      const end = await body(st)
      patchProject(id, (p) => setRun(p, end.state, end.detail, task))
    } catch (e) {
      if (e instanceof Stop) patchProject(id, (q) => setRun(q, 'paused', e.message, task))
      else patchProject(id, (q) => setRun(q, 'error', e.message, task))
    } finally {
      active.delete(id)
    }
  })()
}

export function step(id, st, label) {
  if (st.pause) throw new Stop('Pausado por você')
  st.label = label
  patchProject(id, (p) => setRun(p, 'running', label, st.task))
}

export function start(id, task, { redoShot, refsOnly = false } = {}) {
  const p0 = loadProject(id)
  if (task === 'videos' && (p0.pendingPlan || p0.continuation)) throw new Error('Conclua o planejamento antes de gerar vídeos.')
  runAuto(id, task, task === 'images' ? 'Gerando imagens' : 'Gerando vídeos', async (st) => {
    if (redoShot) {
      step(id, st, 'Refazendo plano')
      await assertBalance(shotPrice(p0, p0.shots.find((x) => x.id === redoShot)))
      const review = p0.shots.find((x) => x.id === redoShot).review
      await genShot(id, redoShot, { redo: true, note: review?.ok === false ? review.fix : '' })
      if (loadProject(id).budget.supervisor) await superviseShot(id, redoShot)
      return { state: 'idle', detail: 'Plano refeito' }
    }
    return produceMedia(id, st, task, refsOnly)
  })
}

/** Gera o que falta (imagens ou vídeos), um por vez. Devolve { state: 'done' | 'review', detail }. */
export async function produceMedia(id, st, task, refsOnly = false) {
  for (;;) {
    const p = loadProject(id)
    const next = nextStep(p, task, st.startedAt, refsOnly)
    if (!next) return { state: 'done', detail: task === 'images' ? (refsOnly ? 'Referências da bíblia prontas' : 'Imagens prontas') : 'Todos os planos prontos' }
    if (next.kind === 'blocked') throw new Error(`${next.label}.`)
    step(id, st, next.label)
    if (next.kind === 'ref') await genRefImage(id, next.code)
    else if (next.kind === 'start') await genStartFrame(id, next.shotId)
    else {
      const sh = p.shots[next.n - 1]
      if (!sh.jobId) await assertBalance(shotPrice(p, sh))
      await genShot(id, next.shotId)
      const stop = await afterShot(id, st, next)
      if (stop) return { state: 'review', detail: stop }
    }
  }
}

function shotPrice(p, sh) {
  const model = sh.videoModel || getSettings().videoModel
  const f = fit(findModel(model), { duration: sh.duration, resolution: p.budget.resolution })
  return priceFor(model, f.resolution, f.duration)
}

/** Depois de cada clipe: supervisor, no máximo um refazer automático (se ligado) e as pausas que Gabriel escolheu. */
async function afterShot(id, st, { shotId, n }) {
  const shot = () => loadProject(id).shots.find((x) => x.id === shotId)
  let p = loadProject(id)
  if (p.budget.supervisor) {
    step(id, st, `Supervisor conferindo o plano ${n}`)
    let review = await superviseShot(id, shotId)
    if (review?.ok === false && p.budget.autoRedo && !shot().autoRedone && !shot().quality?.length) {
      step(id, st, `Refazendo o plano ${n} com a correção do supervisor`)
      setItem(id, 'shot', shotId, { autoRedone: true })
      await assertBalance(shotPrice(p, shot()))
      await genShot(id, shotId, { redo: true, note: review.fix })
      review = await superviseShot(id, shotId)
    }
    if (review?.ok === false) return `Plano ${n}: o supervisor encontrou um problema. ${review.issues.map((x) => x.what).join(' ')} Refaça o plano ou clique em Continuar para aceitar.`.replace(/\s+/g, ' ')
  }
  p = loadProject(id)
  const last = n >= p.shots.length
  if (last) return null
  if (shot().quality?.length) return shot().quality.join(' ')
  if ((p.budget.reviewFirst && !p.budget.firstApproved) || p.budget.reviewEach) {
    patchProject(id, (z) => (z.budget.firstApproved = true))
    return `Plano ${n} pronto. Veja o resultado e clique em Continuar se gostou.`
  }
  return null
}

/**
 * Ao abrir um projeto cujo piloto "estava rodando" mas o servidor reiniciou, mostra como interrompido.
 * (0.5.0) Também tira o "Gerando…" eterno dos blocos e imagens que estavam em andamento, e marca como "incerto"
 * um bloco que caiu durante o envio (o job pode ter sido criado): ele não é reenviado sozinho no Continuar.
 * Devolve true se mudou algo (quem chama grava).
 */
export function reconcile(p) {
  if (active.has(p.id)) return false
  let changed = false
  if (p.run.state === 'running') {
    p.run = { state: 'paused', detail: 'Interrompido (o app foi fechado). Clique em Continuar: o plano em andamento é retomado sem pagar de novo.', task: p.run.task, updatedAt: Date.now() }
    changed = true
  }
  for (const s of p.shots) {
    if (s.status === 'running') {
      changed = true
      if (s.jobId) Object.assign(s, { status: 'todo', detail: 'interrompido: será retomado sem pagar de novo' })
      else Object.assign(s, { status: 'error', uncertain: true, errorAt: Date.now(), detail: '', error: 'O app fechou durante o envio deste plano. Confira em openrouter.ai/activity se o vídeo foi criado antes de usar "Refazer".' })
    }
    if (s.startStatus === 'running') {
      s.startStatus = 'error'
      changed = true
    }
  }
  for (const r of p.refs)
    if (r.status === 'running') {
      Object.assign(r, { status: 'error', error: 'Interrompido (o app foi fechado).', errorAt: Date.now() })
      changed = true
    }
  return changed
}

export const newShotId = () => `s${newId()}`
export const hasFile = (id, rel) => !!rel && existsSync(abs(id, rel))
