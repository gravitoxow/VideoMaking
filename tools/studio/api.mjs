// API HTTP do Estúdio (usada pelo app React). Só aceita conexões do próprio computador.
import { directFrame, batchData, fingerprint, recoverPlan, offers, restore, splitTime } from './plans.mjs'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { writeEnvValue } from '../core.mjs'
import { readJsonBody, sendFile, sendJson } from '../http.mjs'
import { describeModels, findModel, fit, loadVideoModels, priceFor, cachedModels } from './videoModels.mjs'
import * as director from './director.mjs'
import { ROLE_OF } from './director.mjs'
import { allowedDurations, buildSrt, continuityCuts, fileSlug, lintShots, normalizeEditPlan, rescaleTimings, snapDuration } from './continuity.mjs'
import { assemble, assemblePlan, probe, toThumbnail } from './edit.mjs'
import { generateImage } from './images.mjs'
import { refreshImages, imageCatalog, describeText, listTextModels, picks, resolveRoles } from './llm.mjs'
import { copyInto, newId, addSpend, createProject, defaultProject, deleteProject, dirOf, listProjects, loadProject, patchProject, remaining, safePath, saveAsset, saveProject, spent } from './project.mjs'
import { assertBudget, busyLabel, genRefImage, genStartFrame, isActive, needsStartFrame, newShotId, pause, planShot, reconcile, runOp, start } from './runner.mjs'
import { frameSettings, getSettings, hasGeminiKey, saveSettings } from './settings.mjs'

const json = sendJson
const readBody = (req) => readJsonBody(req, 40e6)

const FRAME_MODES = ['start_image', 'prev_last', 'none']
const ASPECTS = ['16:9', '9:16']
const LANGS = ['pt-BR', 'en', 'es', 'none']
const STAGE_IDS = ['idea', 'script', 'bible', 'shots', 'images', 'videos', 'edit', 'publish']
const round = (n) => Math.round(n * 100) / 100
const str = (v, max) => String(v ?? '').slice(0, max)

const currentSpec = () => findModel(getSettings().videoModel)

function view(p) {
  const recovered = !busyLabel(p.id) && recoverPlan(p,currentSpec()?.id)
  if (reconcile(p) || recovered) saveProject(p)
  return describeProject(p)
}

function describeProject(p) {
  const s = getSettings()
  const spec = findModel(s.videoModel)
  const res = p.budget.resolution
  let priceUnknown = false
  const quotes = Object.fromEntries(p.shots.map(x=>[x.id,offers(p,x,s.videoModel)]))
  const priceOf = (x) => {
    const c = quotes[x.id]?.price
    if (c == null && x.status !== 'done') priceUnknown = true
    return c ?? 0
  }
  // Um job enviado já tem reserva no spendLog. Não somar o mesmo vídeo duas vezes.
  const pending = p.shots.filter(x=>x.status!=='done' && (!x.jobId || x.jobFailed))
  const videos = pending.reduce((sum,x)=>sum+priceOf(x),0)
  const videosAll = p.shots.reduce((sum,x)=>sum+priceOf(x),0)
  const uncovered = (!p.shots.length || p.continuation) ? Math.max(0,p.idea.targetSeconds-p.shots.reduce((a,x)=>a+x.duration,0)) : 0
  const forecast = uncovered ? splitTime(uncovered,spec).reduce((a,d)=>{
    const f=fit(spec,{resolution:res,duration:d})
    const c=priceFor(s.videoModel,f.resolution,d)
    if (c==null) priceUnknown=true
    return a+(c??0)
  },0) : 0
  const planned = videos + forecast
  const missingRefs=p.refs.filter(r=>!r.image).length
  // O lote de imagens também prepara quadros pedidos depois de concluir o vídeo.
  const missingStarts = p.shots.filter(needsStartFrame).length
  const images = missingRefs * s.imageCostUsd + missingStarts * frameSettings(s).imageCostUsd
  const byKind = {}
  for (const e of p.spendLog) byKind[e.kind] = (byKind[e.kind] ?? 0) + (e.usd ?? 0)
  // Em versões anteriores só o vídeo tinha modelo persistido por pedido.
  const legacyModels=new Map()
  for(const sh of p.shots)for(const take of [sh,...(sh.takes??[])]){
    if(take.jobId&&take.model)legacyModels.set('shot-'+sh.id+'-'+take.jobId,take.model)
  }
  const already = spent(p)
  // sugestão de orçamento: o que já foi gasto + o que falta + 15% de folga (refazer um bloco ou outro)
  const suggested = Math.max(1, Math.ceil((already + (planned + images) * 1.15) * 2) / 2)
  return {
    ...p, quotes,
    spendLog:p.spendLog.map(e=>e.model||!legacyModels.has(e.key)?e:{...e,model:legacyModels.get(e.key)}),
    sequenceUndo:undefined,
    canUndoSequence:!!p.sequenceUndo && p.sequenceUndo.hash===fingerprint(p,spec?.id,''),
    canApplySequence:!!p.sequenceThread?.at(-1)?.changes?.length && !p.sequenceThread.at(-1).applied && p.sequenceThread.at(-1).hash===fingerprint(p,spec?.id,''),
    spent: already,
    remaining: p.budget.limit ? remaining(p) : 0,
    active: isActive(p.id),
    busy: busyLabel(p.id),
    lint: lintShots(p, spec, x=>x.videoModel?findModel(x.videoModel):spec),
    durations: allowedDurations(spec),
    estimate: { priceUnknown, videos, videosAll, images, total: planned + images, byKind, suggested, missingRefs, missingStarts, uncovered, forecast, uncertain:p.shots.some(x=>x.uncertain) },
  }
}

/** Valida um bloco vindo do Diretor ou criado à mão. Duração já no valor que o modelo aceita (tempos reescalados). */
function normShot(x, p, spec) {
  const codes = new Set(p.refs.map((r) => r.code))
  const refs = [...new Set((Array.isArray(x.refs) ? x.refs : []).map(String))].filter((c) => codes.has(c))
  const mode = FRAME_MODES.includes(x.frameMode) ? x.frameMode : 'none'
  const raw = Number(x.duration) > 0 ? Number(x.duration) : 10
  const duration = snapDuration(spec, raw)
  return {
    id: newShotId(),
    title: str(x.title ?? 'Bloco', 120) || 'Bloco',
    summary: str(x.summary, 1000),
    scene: str(x.scene, 120),
    duration,
    refs,
    frameMode: mode,
    startImage: mode === 'start_image' ? { prompt: str(x.startImage?.prompt, 3000), refs: (Array.isArray(x.startImage?.refs) ? x.startImage.refs : refs).map(String).filter((c) => codes.has(c)) } : undefined,
    continuityNote: str(x.continuityNote, 1000),
    prompt: rescaleTimings(str(x.prompt, 6000), raw, duration),
    audio: !!x.audio,
    dialogue: str(x.dialogue, 1000),
    postNotes: str(x.postNotes, 1000),
    status: 'todo',
  }
}

const compact = (x, i) => ({ n: i + 1, title: x.title, scene: x.scene, duration: x.duration, frameMode: x.frameMode, summary: x.summary })

async function directorAction(id, action, body) {
  const p = loadProject(id)
  const models = await listTextModels()
  const roles = resolveRoles(models, getSettings())
  const spec = currentSpec()
  const st = { ...getSettings(), model: roles[ROLE_OF[action] ?? 'fast'], spec }
  if (action==='inspect' && !models.some(m=>m.id===st.model && m.vision)) throw new Error('Selecione um Diretor principal que aceite imagens.')
  const fb = str(body.feedback ?? (action==='shots' ? p.continuation?.feedback : ''), 20000)
  const what = { sequence:'Conversa sobre planos', resolve:'Correção de alertas', consult:'Conversa', inspect:'Análise visual', ideas: 'Diretor: ideias', develop: 'Diretor: logline', script: 'Diretor: roteiro', scriptReview: 'Diretor: revisão do roteiro', bible: 'Diretor: bíblia', shots: 'Diretor: shot list', shotsReview: 'Diretor: revisão de continuidade', editPlan: 'Editor: plano de montagem', publish: 'Diretor: pacote YouTube' }[action]
  if (!what) throw new Error(`ação desconhecida: ${action}`)
  st.billing = {
    check(cost) {
      const q = loadProject(id)
      if (!q.budget.approvedAt && q.planningLimit===0) throw new Error('O Diretor está desativado pelo teto zero.')
      if (q.budget.approvedAt) assertBudget(q,cost)
      else if (spent(q)+cost > (q.planningLimit ?? 0.5)+1e-9)
        throw new Error('Limite de planejamento atingido. Ajuste o teto do Diretor ou edite os planos manualmente.')
    },
    record(cost,key,estimated) {
      patchProject(id,q=>addSpend(q,'llm',cost,what+(estimated?' (reserva estimada)':''),{key,model:st.model,stage:action,estimated}))
    }
  }
  switch (action) {
    case 'sequence':
    case 'resolve': {
      if(!p.shots.length || p.pendingPlan)throw new Error('Revise os planos antes de consultar a sequência.')
      const problems=[...lintShots(p,spec,x=>x.videoModel?findModel(x.videoModel):spec),...(p.reviewNotes?.issues??[])]
      const auto=action==='resolve'
      if(auto&&!problems.length)throw new Error('Nenhum alerta para resolver.')
      const question=auto?'Corrija todos os pontos de atenção possíveis com mudanças mínimas nos planos. Preserve a história, o estilo e a duração total.':fb.trim()
      if(!question)throw new Error('Escreva sua pergunta sobre os planos.')
      const hash=fingerprint(p,spec?.id,'')
      const answer=await director.sequence(p,st,question,problems)
      patchProject(id,q=>{
        if(hash!==fingerprint(q,currentSpec()?.id,''))throw new Error('Os planos mudaram. Proposta descartada.')
        const entry={question,reply:answer.reply,model:st.model,hash,changes:answer.changes}
        q.sequenceThread=[...(q.sequenceThread??[]),entry].slice(-8)
        if(auto&&entry.changes.length)applySequence(q,entry)
      })
      return {}
    }
    case 'consult':
    case 'inspect': {
      const sh = shotOf(p,body.shotId)
      const answer = await director.consult(p,{...st,spec:sh.videoModel ? findModel(sh.videoModel) : spec},sh,fb,action==='inspect')
      patchProject(id,q=>{
        const s=shotOf(q,sh.id)
        s.thread=[...(s.thread??[]),{question:fb || 'Avaliar o clipe',model:st.model,...answer}].slice(-12)
        if(action==='inspect') s.analysis=answer.reply
      })
      return {}
    }
    case 'ideas': {
      const r = await director.ideas(p, st, { seed: str(body.seed, 500) })
      return { ideas: Array.isArray(r.data) ? r.data.slice(0, 6) : [] }
    }
    case 'develop': {
      const r = await director.develop(p, st)
      patchProject(id, (q) => {
        if (r.data.title) q.title = str(r.data.title, 120)
        q.idea.logline = str(r.data.logline ?? q.idea.logline, 600)
        q.idea.premise = str(r.data.premise, 2000)
        if (r.data.tone && !q.idea.tone) q.idea.tone = str(r.data.tone, 120)
        q.idea.warnings = (Array.isArray(r.data.warnings) ? r.data.warnings : []).map((w) => str(w, 400)).slice(0, 8)
        const sug = Number(r.data.suggestedSeconds)
        q.idea.suggestedSeconds = Number.isFinite(sug) && sug > 0 ? Math.round(sug) : null
      })
      return {}
    }
    case 'script': {
      const r = await director.script(p,st,{feedback:fb})
      patchProject(id, (q) => {
        q.script = r.data
        q.approved.script = false
        if (q.refs.length) q.stale = { ...q.stale, bible: 'O roteiro mudou depois que a bíblia foi criada. Confira se personagens e cenários ainda batem (ou refaça a bíblia).' }
        if (q.shots.length) q.stale = { ...q.stale, shots: 'O roteiro mudou depois da shot list. Replaneje os blocos que ainda não foram gerados.' }
      })
      return {}
    }
    case 'scriptReview': {
      const r = await director.scriptReview(p, st)
      patchProject(id, (q) => (q.scriptReview = r.data))
      return {}
    }
    case 'bible': {
      const r = await director.bible(p, st)
      patchProject(id, (q) => {
        q.style = { look: str(r.data.style?.look, 600), negative: str(r.data.style?.negative, 600) }
        const old = new Map(q.refs.map((x) => [x.code, x]))
        const used = new Set()
        const fresh = []
        for (const x of Array.isArray(r.data.refs) ? r.data.refs : []) {
          let code = String(x.code ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || `REF${fresh.length + 1}`
          while (used.has(code)) code = `${code}-2` // o Diretor às vezes repete códigos
          used.add(code)
          const prev = old.get(code)
          const lock = str(x.lock, 1200)
          const imagePrompt = str(x.imagePrompt, 2000)
          fresh.push({
            code,
            kind: ['character', 'location', 'prop'].includes(x.kind) ? x.kind : 'character',
            name: str(x.name ?? code, 120),
            description: str(x.description, 1000),
            lock,
            imagePrompt,
            image: prev?.image,
            baseImage: prev?.baseImage,
            // a imagem antiga continua, mas avisa se a descrição mudou
            imageOutdated: !!prev?.image && (prev.lock !== lock || prev.imagePrompt !== imagePrompt),
          })
        }
        q.refs = [...fresh, ...q.refs.filter((x) => !used.has(x.code) && x.baseImage)]
        q.approved.bible = false
        q.stale = { ...q.stale, bible: undefined, ...(q.shots.length ? { shots: 'A bíblia mudou depois da shot list. Confira os códigos dos blocos (ou replaneje os que ainda não foram gerados).' } : {}) }
      })
      return {}
    }
    case 'shots': {
      if (!p.script.trim()) throw new Error('Preencha o roteiro primeiro.')
      if (p.pendingPlan) throw new Error('Revise o lote salvo antes de gerar outro.')
      const hash=fingerprint(p,spec?.id,fb)
      const keep=p.shots.filter(x=>p.continuation || x.status==='done' || x.jobId || x.uncertain || x.clip || x.origin==='manual' || x.startFrame)
      const info=models.find(m=>m.id===st.model)
      const target=info?.reasoning || /^deepseek\//i.test(st.model)?2:4
      const batch=p.smallBatch===st.model?1:Math.min(target,Math.max(1,Math.floor((info?.outputLimit||6500)/1300)))
      let r
      try {
        r=await director.shots(p,{...st,outputLimit:info?.outputLimit},{feedback:fb,keep:keep.map(compact),batch,spec})
      } catch(err) {
        if(err.limit)patchProject(id,q=>{q.smallBatch=st.model})
        throw err
      }
      const data=batchData(r.data)
      const fresh=[]
      for(const x of data.shots){
        const shot={...normShot(x,p,spec),origin:'director'}
        fresh.push(directFrame(shot,[...keep,...fresh],spec))
      }
      const key=x=>String(x??'').trim().toLowerCase().replace(/\s+/g,' ')
      const prompts=new Set(keep.map(x=>key(x.prompt)))
      const summaries=new Set(keep.map(x=>key(x.summary)).filter(Boolean))
      for(const x of fresh) {
        if(prompts.has(key(x.prompt)) || (key(x.summary) && summaries.has(key(x.summary))))
          throw new Error('O Diretor repetiu uma cena. Os planos anteriores foram preservados. Revise o roteiro ou complete à mão.')
        prompts.add(key(x.prompt))
        if(key(x.summary)) summaries.add(key(x.summary))
      }
      patchProject(id,q=>{
        if(fingerprint(q,spec?.id,fb)!==hash) throw new Error('O projeto mudou durante o planejamento. Os planos atuais foram preservados.')
        delete q.smallBatch
        q.shots=[...keep,...fresh]
        q.continuation=data.more ? {feedback:fb} : undefined
        q.shotNotes=str(data.notes || '',2000)
        q.approved.shots=false
        q.reviewNotes=[]
        q.stale={...q.stale,shots:undefined}
      })
      return {}
    }
    case 'shotsReview': {
      const r = await director.shotsReview(p, st)
      patchProject(id, (q) => (q.reviewNotes = r.data && typeof r.data === 'object' ? r.data : []))
      return {}
    }
    case 'editPlan': {
      const r = await director.editPlan(p, st)
      patchProject(id, (q) => (q.editPlan = normalizeEditPlan(r.data, q.shots).plan))
      return {}
    }
    case 'publish': {
      const r = await director.publish(p, st)
      patchProject(id, (q) => {
        const d = r.data ?? {}
        q.publish = {
          ...q.publish,
          youtubeTitle: str(d.youtubeTitle, 100),
          description: str(d.description, 5000),
          tags: (Array.isArray(d.tags) ? d.tags : []).map((t) => str(t, 60)).slice(0, 25),
          hashtags: str(d.hashtags, 200),
          thumbPrompt: str(d.thumbPrompt, 2000),
          thumbText: str(d.thumbText, 40),
          thumbRefs: (Array.isArray(d.thumbRefs) ? d.thumbRefs : []).map(String).filter((c) => q.refs.some((x) => x.code === c)),
          trailerPlan: cleanTrailer(d.trailerPlan, q.shots),
          pinnedComment: str(d.pinnedComment, 500),
        }
      })
      return {}
    }
  }
}

/** Cortes do trailer apontam para o bloco pelo id (reordenar blocos não troca o corte de lugar). */
function cleanTrailer(list, shots) {
  const out = []
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== 'object') continue
    const sh = shots.find((x) => x.id === c.shotId) ?? shots[Number(c.shot) - 1]
    if (!sh) continue
    const from = Math.max(0, Number(c.from) || 0)
    const to = Math.max(from + 0.5, Number(c.to) || from + 2)
    out.push({ shotId: sh.id, from: round(from), to: round(to) })
  }
  return out.slice(0, 16)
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

const EDITABLE_SHOT = ['title', 'summary', 'scene', 'duration', 'refs', 'frameMode', 'startImage', 'continuityNote', 'prompt', 'audio', 'dialogue', 'postNotes']
// mudar estes campos num bloco já gerado pede "Refazer" para valer
const AFFECTS_VIDEO = ['duration', 'refs', 'frameMode', 'startImage', 'prompt', 'audio']

/** Valida a edição de um bloco com as mesmas regras de um bloco novo (duração do modelo, modo de quadro conhecido, refs existentes). */
function cleanShotPatch(body, p, spec) {
  const codes = new Set(p.refs.map((r) => r.code))
  const out = {}
  for (const k of EDITABLE_SHOT) {
    if (body[k] === undefined) continue
    const v = body[k]
    if (k === 'duration') out.duration = snapDuration(spec, v)
    else if (k === 'frameMode') {
      if (!FRAME_MODES.includes(v)) throw new Error(`Modo de quadro inicial desconhecido: ${v}`)
      out.frameMode = v
    } else if (k === 'refs') out.refs = [...new Set((Array.isArray(v) ? v : []).map(String))].filter((c) => codes.has(c))
    else if (k === 'startImage') out.startImage = v && typeof v === 'object' ? { prompt: str(v.prompt, 3000), refs: (Array.isArray(v.refs) ? v.refs : []).map(String).filter((c) => codes.has(c)) } : undefined
    else if (k === 'audio') out.audio = !!v
    else out[k] = str(v, k === 'prompt' ? 6000 : 1000)
  }
  return out
}

function applySequence(p,entry){
  const spec=currentSpec()
  if(!entry?.changes?.length || entry.applied || entry.hash!==fingerprint(p,spec?.id,''))throw new Error('A sequência mudou. Peça uma nova proposta.')
  const before=structuredClone(p.shots)
  const seen=new Set()
  for(const {n,patch} of entry.changes){
    const s=p.shots[n-1]
    if(!s || seen.has(n) || s.status==='running' || (s.jobId&&s.status!=='done'&&!s.jobFailed))throw new Error('Plano duplicado ou em produção. Sequência preservada.')
    seen.add(n)
    if(patch.dialogue!==undefined && patch.dialogue!==s.dialogue && !patch.prompt)throw new Error('A nova fala precisa de um prompt atualizado.')
    const model=s.videoModel?findModel(s.videoModel):spec
    if([...(patch.refs??[]),...(patch.startImage?.refs??[])].some(code=>!p.refs.some(r=>r.code===code)))throw new Error('O Diretor sugeriu referências fora da Bíblia. Planos preservados.')
    const changes=cleanShotPatch(patch,p,model)
    if(s.startFrame && ((changes.frameMode&&changes.frameMode!==s.frameMode)||changes.startImage))throw new Error('O plano '+n+' já tem quadro inicial. Ajuste a imagem em Imagens.')
    if(changes.duration)changes.prompt=rescaleTimings(changes.prompt??s.prompt,changes.prompt?patch.duration:s.duration,changes.duration)
    Object.assign(s,changes)
    if(s.clip && Object.keys(changes).some(k=>AFFECTS_VIDEO.includes(k)))s.edited=true
  }
  for(let i=0;i<p.shots.length;i++){
    const s=p.shots[i]
    if(seen.has(i+1)&&!s.startFrame)directFrame(s,p.shots.slice(0,i),s.videoModel?findModel(s.videoModel):spec)
  }
  p.sequenceUndo={shots:before,reviewNotes:p.reviewNotes,approved:!!p.approved.shots,hash:fingerprint(p,spec?.id,'')}
  p.approved.shots=false
  const outstanding=p.reviewNotes?.issues?.filter(x=>!seen.has(x.shot))??[]
  p.reviewNotes=outstanding.length?{issues:outstanding,summary:'Confira os alertas restantes.'}:[]
  entry.applied=true
}

function cleanIdea(b) {
  const out = {}
  if (typeof b.text === 'string') out.text = str(b.text, 8000)
  if (ASPECTS.includes(b.aspect)) out.aspect = b.aspect
  if (b.targetSeconds !== undefined) out.targetSeconds = Math.max(10, Math.min(900, Math.round(Number(b.targetSeconds) || 60)))
  if (typeof b.tone === 'string') out.tone = str(b.tone, 120)
  if (LANGS.includes(b.language)) out.language = b.language
  if (typeof b.logline === 'string') out.logline = str(b.logline, 600)
  if (typeof b.premise === 'string') out.premise = str(b.premise, 2000)
  return out
}

function cleanPublish(b, p) {
  const out = {}
  for (const [k, max] of [['youtubeTitle', 100], ['description', 5000], ['hashtags', 200], ['thumbPrompt', 2000], ['thumbText', 40], ['pinnedComment', 500]]) if (typeof b[k] === 'string') out[k] = str(b[k], max)
  if (Array.isArray(b.tags)) out.tags = b.tags.map((t) => str(t, 60)).filter(Boolean).slice(0, 25)
  if (Array.isArray(b.thumbRefs)) out.thumbRefs = b.thumbRefs.map(String).filter((c) => p.refs.some((r) => r.code === c))
  if (Array.isArray(b.trailerPlan)) out.trailerPlan = cleanTrailer(b.trailerPlan, p.shots)
  return out
}

const UPLOAD_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg' }

function saveDataUrl(id, folder, name, dataUrl, kind = 'image') {
  const m = String(dataUrl).match(/^data:([^;,]+);base64,(.*)$/s)
  if (!m) throw new Error('Arquivo inválido.')
  const ext = UPLOAD_TYPES[m[1].toLowerCase()]
  // antes, qualquer tipo virava ".bin" e só falhava lá na frente (ex.: foto HEIC do celular como referência)
  if (!ext || !m[1].startsWith(kind)) throw new Error(kind === 'image' ? 'Envie a imagem em PNG, JPG ou WEBP.' : 'Envie a trilha em MP3, WAV, M4A ou OGG.')
  return saveAsset(id, folder, `${name}.${ext}`, Buffer.from(m[2], 'base64'))
}

const clipPath = (id, sh) => (sh?.clip ? join(dirOf(id), sh.clip) : null)

async function outputs(id, what, body) {
  const p = loadProject(id)
  const dir = join(dirOf(id), 'final')
  mkdirSync(dir, { recursive: true })
  const cardFile = (key, data) => {
    if (!data) return null
    const rel = saveDataUrl(id, 'final/cards', key, data)
    return join(dirOf(id), rel)
  }
  const musicFile = p.outputs.music && existsSync(join(dirOf(id), p.outputs.music)) ? join(dirOf(id), p.outputs.music) : undefined
  if (what === 'film') {
    const missing = p.shots.map((x, i) => (x.clip && existsSync(clipPath(id, x)) ? null : i + 1)).filter(Boolean)
    if (!p.shots.length || missing.length) throw new Error(`Faltam vídeos dos blocos: ${missing.join(', ') || 'nenhum bloco'}.`)
    const { plan } = normalizeEditPlan(p.editPlan ?? { fade: 0.6, music: { volume: 0.25 } }, p.shots)
    const clips = continuityCuts(plan.clips, p.shots)
    const items = []
    const owners = []
    const tc = plan.titleCard && body.cards?.title ? cardFile('title', body.cards.title) : null
    if (tc) {
      items.push({ image: tc, seconds: plan.titleCard.seconds, transition: 'cut' })
      owners.push(null)
    }
    for (const c of clips) {
      const sh = p.shots.find((x) => x.id === c.shotId)
      // depois da cartela de abertura, entra com mergulho no preto (fica com cara de abertura de filme)
      const transition = items.length ? (owners.length && owners[owners.length - 1] === null && c.transition === 'cut' ? 'fade' : c.transition) : 'cut'
      items.push({ file: clipPath(id, sh), from: c.from || 0, to: c.to ?? undefined, transition, tsec: transition === 'fade' && !c.seam ? Math.max(0.8, c.transitionSec) : c.transitionSec })
      owners.push(sh)
    }
    const ec = plan.endCard && body.cards?.end ? cardFile('end', body.cards.end) : null
    if (ec) {
      items.push({ image: ec, seconds: plan.endCard.seconds, transition: 'fade', tsec: 0.8 })
      owners.push(null)
    }
    const out = join(dir, 'filme.mp4')
    const res = ['480p', '720p', '1080p'].includes(body.resolution) ? body.resolution : '720p'
    const r = await assemblePlan(items, out, { aspect: p.idea.aspect, resolution: res, fade: Math.min(2, Math.max(0, Number(body.fade ?? plan.fade ?? 0.6) || 0)), music: musicFile, musicVolume: Number(body.musicVolume ?? plan.music.volume ?? 0.25) })
    // legendas das falas, no tempo em que cada bloco caiu no filme montado
    const entries = owners.map((sh, i) => (sh?.dialogue?.trim() ? { start: r.spans[i].start, end: r.spans[i].end, text: sh.dialogue } : null)).filter(Boolean)
    const srt = buildSrt(entries)
    if (srt) writeFileSync(join(dir, 'legendas.srt'), srt)
    patchProject(id, (q) => {
      q.outputs.film = { file: 'final/filme.mp4', duration: r.duration, at: Date.now(), resolution: res }
      if (srt) q.outputs.subtitles = { file: 'final/legendas.srt', at: Date.now() }
      else delete q.outputs.subtitles
    })
  } else if (what === 'trailer') {
    const plan = cleanTrailer(p.publish.trailerPlan, p.shots)
    if (!plan.length) throw new Error('Peça primeiro o pacote do YouTube ao Diretor: ele escolhe os cortes do trailer.')
    const segs = []
    for (const c of plan) {
      const sh = p.shots.find((x) => x.id === c.shotId)
      const file = clipPath(id, sh)
      if (!file || !existsSync(file)) throw new Error(`O bloco "${sh?.title ?? '?'}" do plano do trailer não tem vídeo.`)
      const d = (await probe(file)).duration
      const from = Math.max(0, Math.min(Number(c.from) || 0, d - 0.5))
      segs.push({ file, from, to: Math.min(d, Math.max(from + 0.5, Number(c.to) || from + 2)), transition: 'cut' })
    }
    const card = body.cards?.title ? cardFile('trailer-title', body.cards.title) : null
    if (card) segs.push({ image: card, seconds: 2.5, transition: 'fade', tsec: 0.6 })
    const out = join(dir, 'trailer.mp4')
    const r = await assemble(segs, out, { aspect: p.idea.aspect, resolution: '720p', fade: 0.3, music: musicFile, musicVolume: 0.45 })
    patchProject(id, (q) => (q.outputs.trailer = { file: 'final/trailer.mp4', duration: r.duration, at: Date.now() }))
  } else if (what === 'thumb') {
    const s = getSettings()
    assertBudget(p, s.imageCostUsd)
    const refs = (p.publish.thumbRefs ?? []).map((c) => p.refs.find((r) => r.code === c)).filter((r) => r?.image)
    const prompt = `${str(body.prompt, 3000) || p.publish.thumbPrompt}\nYouTube thumbnail, 16:9, bold composition, high contrast, subject large and readable on a small phone screen.${p.style.look ? ` Style: ${p.style.look}.` : ''} No text, no letters, no logos, no watermark. Keep character faces identical to the reference images.`
    const img = await generateImage({ projectId:id,label:'Thumbnail', prompt, refPaths: refs.map((r) => join(dirOf(id), r.image)), aspect: '16:9', settings: s })
    const raw = saveAsset(id, 'frames', `thumb-raw-${Date.now().toString(36)}.${img.ext}`, img.buffer)
    await toThumbnail(join(dirOf(id), raw), join(dir, 'thumbnail-base.jpg'))
    copyFileSync(join(dir, 'thumbnail-base.jpg'), join(dir, 'thumbnail.jpg'))
    patchProject(id, (q) => {
      q.outputs.thumb = { file: 'final/thumbnail.jpg', base: 'final/thumbnail-base.jpg', at: Date.now(), text: '' }
    })
  } else if (what === 'thumb-frame') {
    // grátis: usa um quadro que já existe (imagem de partida, último quadro de um bloco ou referência)
    const rel = String(body.rel ?? '')
    const allowed = new Set([...p.shots.flatMap((x) => [x.startFrame, x.lastFrame]), ...p.refs.map((r) => r.image)].filter(Boolean))
    if (!allowed.has(rel)) throw new Error('Escolha um quadro do próprio projeto.')
    await toThumbnail(safePath(id, rel), join(dir, 'thumbnail-base.jpg'))
    copyFileSync(join(dir, 'thumbnail-base.jpg'), join(dir, 'thumbnail.jpg'))
    patchProject(id, (q) => (q.outputs.thumb = { file: 'final/thumbnail.jpg', base: 'final/thumbnail-base.jpg', at: Date.now(), text: '' }))
  } else if (what === 'thumb-text') {
    // o app desenha o título por cima da thumbnail (no navegador) e manda a imagem pronta
    if (!p.outputs.thumb) throw new Error('Faça a thumbnail primeiro.')
    const tmp = saveDataUrl(id, 'frames', `thumb-text-${Date.now().toString(36)}`, body.dataUrl)
    await toThumbnail(safePath(id, tmp), join(dir, 'thumbnail.jpg'))
    patchProject(id, (q) => (q.outputs.thumb = { ...q.outputs.thumb, at: Date.now(), text: str(body.text, 40) }))
  } else if (what === 'youtube') {
    const y = p.publish
    const txt = [
      `TÍTULO\n${y.youtubeTitle}`,
      `DESCRIÇÃO\n${y.description}`,
      `TAGS\n${(y.tags ?? []).join(', ')}`,
      `HASHTAGS\n${y.hashtags}`,
      `COMENTÁRIO FIXADO\n${y.pinnedComment}`,
      'AO PUBLICAR (YouTube Studio)\n- Em "Conteúdo alterado ou sintético", marque SIM (o curta foi feito com IA).\n- Envie a thumbnail.jpg em "Miniatura".' + (p.outputs.subtitles ? '\n- Em "Legendas", envie o arquivo legendas.srt.' : ''),
    ].join('\n\n')
    writeFileSync(join(dir, 'youtube.txt'), `${txt}\n`)
    patchProject(id, (q) => (q.outputs.youtube = { file: 'final/youtube.txt', at: Date.now() }))
  } else throw new Error('saída desconhecida')
}

const MIME = { '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.srt': 'application/x-subrip; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aac': 'audio/aac' }
const NICE = { 'final/filme.mp4': '', 'final/trailer.mp4': '-trailer', 'final/thumbnail.jpg': '-thumbnail', 'final/legendas.srt': '-legendas', 'final/youtube.txt': '-youtube' }

function serveFile(req, res, id, rel, download) {
  const file = safePath(id, rel)
  if (!existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: 'arquivo não encontrado' })
  let filename
  if (download && NICE[rel] !== undefined) {
    // "A-Ultima-Luz.mp4" em vez de "filme.mp4"
    let title = 'curta'
    try {
      title = loadProject(id).title
    } catch {
      /* usa o padrão */
    }
    filename = `${fileSlug(title)}${NICE[rel]}${extname(rel)}`
  }
  return sendFile(req, res, file, { contentType: MIME[extname(file).toLowerCase()] || 'application/octet-stream', download, filename })
}

/** Devolve true se tratou a requisição. */
export async function handle(req, res, url) {
  const path = url.pathname.replace(/^\/local-api\/studio\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const m = req.method
  try {
    if(path[0]==='exchange' && m==='GET'){
      try{
        const response=await fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json',{signal:AbortSignal.timeout(5000)})
        const [row]=await response.json()
        const rate=Number(row.valor)
        if(response.ok&&Number.isFinite(rate)&&rate>0&&typeof row.data==='string')return json(res,200,{rate,date:row.data})
      }catch{}
      return json(res,503,{error:'Cotação indisponível. Informe o valor do dólar manualmente.'})
    }
    if (path[0] === 'settings') {
      if (m === 'POST') {
        const b = await readBody(req)
        if (typeof b.geminiKey === 'string') writeEnvValue('GEMINI_API_KEY', b.geminiKey.trim() || undefined)
        saveSettings(b)
      }
      return json(res, 200, { settings: getSettings(), hasGeminiKey: hasGeminiKey() })
    }
    if(path[0]==='image-models' && m==='GET') return json(res,200,{images:await refreshImages()})
    if (path[0] === 'models' && m === 'GET') {
      const models = await listTextModels(true)
      return json(res, 200, { images:imageCatalog(), models: models.sort((a, b) => b.created - a.created), featured: describeText(models), picks: picks(models), roles: resolveRoles(models, getSettings()) })
    }
    if (path[0] === 'video-models' && m === 'GET') {
      await loadVideoModels(url.searchParams.has('refresh'))
      return json(res, 200, { models: describeModels(cachedModels(), getSettings().videoModel) })
    }
    await loadVideoModels()
    if(path[0]==='library' && m==='GET') {
      return json(res,200,listProjects().flatMap(item=>loadProject(item.id).refs.filter(r=>r.image).map(r=>({
        project:item.id,title:item.title,code:r.code,name:r.name,image:r.image
      }))))
    }
    if (path[0] !== 'projects') return json(res, 404, { error: 'rota desconhecida' })

    if (path.length === 1) {
      if (m === 'GET') return json(res, 200, listProjects())
      if (m === 'POST') {
        const b = await readBody(req)
        return json(res, 200, view(createProject({ title: str(b.title || 'Novo curta', 120), ...(b.idea && typeof b.idea==='object'?{idea:{...defaultProject().idea,...cleanIdea(b.idea)}}:{}) })))
      }
    }
    const id = path[1]
    const sub = path[2]
    if (!sub) {
      if (m === 'GET') return json(res, 200, view(loadProject(id)))
      if (m === 'DELETE') {
        const result = await deleteProject(id, () => {
          if (busyLabel(id)) throw new Error('Há uma geração em andamento. Pause antes de apagar.')
        })
        return json(res, 200, result)
      }
    }
    if (sub === 'budget' && m === 'GET') {
      const resolution = url.searchParams.get('resolution')
      if (!['480p','720p','1080p'].includes(resolution)) return json(res, 400, { error: 'Resolução inválida.' })
      // Simula os mesmos modelos, durações e preços da produção sem salvar o orçamento.
      const p = loadProject(id)
      const result = describeProject({ ...p, budget: { ...p.budget, resolution } })
      return json(res, 200, result.estimate)
    }
    if (sub === 'file' && m === 'GET') return serveFile(req, res, id, url.searchParams.get('p') || '', url.searchParams.has('download'))
    if (sub === 'shots' && path[4] === 'preview' && m === 'GET') {
      // o que vai ser enviado de verdade para este bloco (prompt final com descrição fixa e estilo)
      const p = loadProject(id)
      const sh = shotOf(p, path[3])
      const plan = planShot(p, sh, sh.videoModel ? findModel(sh.videoModel) : currentSpec())
      return json(res, 200, { prompt: plan.prompt, refs: plan.sent.map((r, i) => ({ n: i + 1, code: r.code, name: r.name })), missing: sh.refs.filter((c) => !plan.all.some((r) => r.code === c)), omitted: plan.all.filter(r=>!plan.sent.includes(r)).map(r=>r.code), first: plan.first?.kind ?? null })
    }

    const body = m === 'GET' ? {} : await readBody(req)
    const busy = () => {
      const b = busyLabel(id)
      if (b) throw new Error(isActive(id) ? 'Há uma geração em andamento neste projeto. Pause primeiro.' : `Espere terminar: ${b}.`)
    }

    if (['shots','refs'].includes(sub)) busy()
    if (sub === 'fields' && m === 'PUT') {
      if(body.approved?.shots && (loadProject(id).continuation || loadProject(id).pendingPlan)) throw new Error('Conclua o planejamento antes de aprovar.')
      patchProject(id, (p) => {
        if (typeof body.memory==='string') p.memory=str(body.memory,1800)
        if (Number.isFinite(body.planningLimit)) p.planningLimit=Math.min(10,Math.max(0,body.planningLimit))
        if (typeof body.title === 'string') p.title = str(body.title, 120) || p.title
        if (body.idea && typeof body.idea === 'object') p.idea = { ...p.idea, ...cleanIdea(body.idea) }
        if (typeof body.script === 'string') {
          if (body.script !== p.script && p.approved.bible && p.refs.length) p.stale = { ...p.stale, bible: 'O roteiro mudou depois que a bíblia foi aprovada. Confira se personagens e cenários ainda batem.' }
          p.script = str(body.script, 200000)
        }
        if (body.style && typeof body.style === 'object') p.style = { ...p.style, ...(typeof body.style.look === 'string' ? { look: str(body.style.look, 600) } : {}), ...(typeof body.style.negative === 'string' ? { negative: str(body.style.negative, 600) } : {}) }
        if (body.approved && typeof body.approved === 'object') for (const k of STAGE_IDS) if (typeof body.approved[k] === 'boolean') p.approved[k] = body.approved[k]
        if (body.publish && typeof body.publish === 'object') p.publish = { ...p.publish, ...cleanPublish(body.publish, p) }
        if (body.editPlan && typeof body.editPlan === 'object') p.editPlan = normalizeEditPlan(body.editPlan, p.shots).plan
        if (body.dismissStale && typeof body.dismissStale === 'string') p.stale = { ...p.stale, [body.dismissStale]: undefined }
      })
    } else if (sub==='sequence' && m==='POST'){
      busy()
      patchProject(id,p=>{
        if(path[3]==='apply')return applySequence(p,p.sequenceThread?.at(-1))
        const undo=p.sequenceUndo
        if(path[3]!=='undo'||!undo||undo.hash!==fingerprint(p,currentSpec()?.id,''))throw new Error('A sequência já mudou. Não é possível desfazer sem perder outras edições.')
        p.shots=undo.shots
        p.reviewNotes=undo.reviewNotes
        p.approved.shots=undo.approved
        delete p.sequenceUndo
      })
    } else if (sub === 'director' && m === 'POST') {
      busy()
      const out = await runOp(id, path[3] === 'editPlan' ? 'Editor pensando' : 'Diretor trabalhando', () => directorAction(id, path[3], body))
      return json(res, 200, { ...out, project: view(loadProject(id)) })
    } else if (sub==='adopt-plan' && m==='POST') {
      busy()
      patchProject(id,p=>{
        if(!p.pendingPlan?.shots?.length) throw new Error('Nenhum lote salvo.')
        const ids=new Set(p.shots.map(s=>s.id))
        p.shots.push(...p.pendingPlan.shots.filter(s=>!ids.has(s.id)))
        p.continuation={feedback:p.pendingPlan.feedback??''}
        p.approved.shots=false
        delete p.pendingPlan
      })
    } else if (sub==='discard-plan' && m==='POST') {
      busy()
      patchProject(id,p=>{delete p.pendingPlan;delete p.continuation})
    } else if (sub==='reuse' && m==='POST') {
      busy()
      if(typeof body.project!=='string')throw new Error('Projeto inválido.')
      const source=loadProject(body.project)
      const ref=refOf(source,body.code)
      const ext=extname(ref.image??'')
      if (!['.jpg','.jpeg','.png','.webp'].includes(ext)) throw new Error('Referência indisponível.')
      patchProject(id,p=>{
        if(p.refs.some(r=>r.code===ref.code)) throw new Error('O projeto já possui este código.')
        const image=copyInto(id,'assets',newId()+ext,safePath(source.id,ref.image))
        p.refs.push({...ref,image,baseImage:undefined,status:'done',error:''})
        p.approved.bible=false
      })
    } else if (sub === 'refs') {
      const code = path[3]
      const act = path[4]
      if (!code && m === 'POST') {
        patchProject(id, (p) => {
          const c = String(body.code || 'NOVO').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || 'NOVO'
          if (p.refs.some((r) => r.code === c)) throw new Error(`Já existe uma referência ${c}.`)
          p.refs.push({ code: c, kind: ['character', 'location', 'prop'].includes(body.kind) ? body.kind : 'character', name: str(body.name || c, 120), description: '', lock: '', imagePrompt: '' })
        })
      } else if (code && !act && m === 'PUT') {
        patchProject(id, (p) => {
          const r = refOf(p, code)
          for (const k of EDITABLE_REF) {
            if (body[k] === undefined) continue
            const v = k === 'kind' ? (['character', 'location', 'prop'].includes(body.kind) ? body.kind : r.kind) : str(body[k], k === 'imagePrompt' ? 2000 : 1200)
            if ((k === 'lock' || k === 'imagePrompt') && r.image && v !== r[k]) r.imageOutdated = true
            r[k] = v
          }
        })
      } else if (code && !act && m === 'DELETE') {
        busy()
        patchProject(id, (p) => {
          p.refs = p.refs.filter((x) => x.code !== code)
          for (const s of p.shots) s.refs = s.refs.filter((c) => c !== code)
        })
      } else if (code && act === 'upload' && m === 'POST') {
        busy()
        const as = body.as === 'base' ? 'baseImage' : 'image'
        refOf(loadProject(id), code)
        const rel = saveDataUrl(id, 'assets', `${code}-${as}-${Date.now().toString(36)}`, body.dataUrl)
        patchProject(id, (p) => {
          const r = refOf(p, code)
          r[as] = rel
          if(as==='base'&&r.image)r.imageOutdated=true
          if (as === 'image') Object.assign(r, { imageOutdated: false, status: 'done', error: '' })
        })
      } else if (code && act === 'generate' && m === 'POST') {
        busy()
        await runOp(id, `Gerando imagem ${code}`, () => genRefImage(id, code, str(body.change,1200).trim()))
      } else if (code && act === 'clear' && m === 'POST') {
        patchProject(id, (p) => {
          const r = refOf(p, code)
          delete r.image
          r.imageOutdated = false
        })
      } else return json(res, 404, { error: 'rota desconhecida' })
    } else if (sub === 'shots') {
      const sid = path[3]
      const act = path[4]
      if (sid && act==='restore' && m==='POST') {
        busy()
        patchProject(id,p=>restore(p,shotOf(p,sid),body.clip))
      } else if (sid && act==='production' && m==='POST') {
        busy()
        patchProject(id,p=>{
          const sh=shotOf(p,sid)
          if (sh.uncertain || (sh.status!=='done' && sh.jobId && !sh.jobFailed)) throw new Error('Confira a geração pendente antes de trocar.')
          const model=str(body.model,150)
          if(model && !offers(p,sh,getSettings().videoModel).options.some(x=>x.id===model)) throw new Error('Modelo incompatível.')
          sh.videoModel=model
          if(sh.clip) sh.edited=true
        })
      } else if (!sid && m === 'POST') {
        patchProject(id, p=>{p.shots.push({...normShot({title:'Novo plano',duration:10,frameMode:'none',...body},p,currentSpec()),origin:'manual'});p.approved.shots=false})
      } else if (sid === 'reorder' && m === 'POST') {
        busy()
        patchProject(id, (p) => {
          const by = new Map(p.shots.map((s) => [s.id, s]))
          const ids = Array.isArray(body.ids) ? body.ids : []
          const next = ids.map((x) => by.get(x)).filter(Boolean)
          // blocos que não vieram na lista vão para o fim (nunca some um bloco já pago por um pedido incompleto)
          p.shots = [...new Set([...next, ...p.shots.filter((x) => !next.includes(x))])]
        })
      } else if (sid === 'fit' && m === 'POST') {
        // ajusta a duração dos blocos ainda não gerados ao que o modelo aceita, reescalando os tempos do prompt
        busy()
        const spec = currentSpec()
        patchProject(id, (p) => {
          for (const s of p.shots) {
            if (s.status === 'done' || s.status === 'running') continue
            const d = snapDuration(spec, s.duration)
            if (d !== s.duration) {
              s.prompt = rescaleTimings(s.prompt, s.duration, d)
              s.duration = d
            }
          }
        })
      } else if (sid && !act && m === 'PUT') {
        patchProject(id, (p) => {
          const s = shotOf(p, sid)
          if (s.status === 'running') throw new Error('Este bloco está gerando agora. Espere terminar para editar.')
          const patch = cleanShotPatch(body, p, s.videoModel ? findModel(s.videoModel) : currentSpec())
          if (patch.duration && patch.duration !== s.duration && patch.prompt === undefined) patch.prompt = rescaleTimings(s.prompt, s.duration, patch.duration)
          const changes = Object.keys(patch).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(s[k]))
          Object.assign(s, patch)
          if(changes.length){s.origin='manual';p.approved.shots=false}
          if (body.frameMode && body.frameMode !== 'start_image') delete s.startFrame
          if (s.status === 'done' && changes.some((k) => AFFECTS_VIDEO.includes(k))) s.edited = true
        })
      } else if (sid && !act && m === 'DELETE') {
        busy()
        patchProject(id, (p) => (p.shots = p.shots.filter((x) => x.id !== sid)))
      } else if (sid && act === 'start-frame' && m === 'POST') {
        busy()
        await runOp(id, 'Gerando quadro inicial', () => genStartFrame(id, sid, str(body.change,1200).trim()))
      } else if (sid && act === 'upload-start' && m === 'POST') {
        shotOf(loadProject(id), sid)
        const rel = saveDataUrl(id, 'frames', `${sid}-start-up-${Date.now().toString(36)}`, body.dataUrl)
        patchProject(id, (p) => Object.assign(shotOf(p, sid), { startFrame: rel, startStatus: 'done', error: '', ...(body.activate ? {frameMode:'start_image', edited:!!shotOf(p,sid).clip} : {}) }))
      } else return json(res, 404, { error: 'rota desconhecida' })
    } else if (sub === 'budget' && m === 'POST') {
      busy()
      patchProject(id, (p) => {
        const limit = Number(body.limit)
        if (!(limit > 0)) throw new Error('Informe um orçamento maior que zero.')
        if (limit > 200) throw new Error('Por segurança o orçamento por projeto vai até US$ 200.')
        p.recovered=false
        p.budget = {
          ...p.budget,
          limit: round(limit),
          approvedAt: Date.now(),
          resolution: ['480p', '720p', '1080p'].includes(body.resolution) ? body.resolution : p.budget.resolution,
          audio: body.audio !== false,
          reviewFirst: body.reviewFirst !== false,
          reviewEach: !!body.reviewEach,
        }
      })
    } else if (sub === 'run' && m === 'POST') {
      const task = body.task === 'images' ? 'images' : 'videos'
      if (body.redoShot !== undefined) shotOf(loadProject(id), String(body.redoShot))
      start(id, task, { refsOnly:task==='images'&&body.refsOnly===true, redoShot: body.redoShot === undefined ? undefined : String(body.redoShot) })
    } else if (sub === 'pause' && m === 'POST') {
      pause(id)
    } else if (sub === 'music' && m === 'POST') {
      const rel = saveDataUrl(id, 'assets', `music-${Date.now().toString(36)}`, body.dataUrl, 'audio')
      patchProject(id, (p) => (p.outputs.music = rel))
    } else if (sub === 'make' && m === 'POST') {
      busy()
      const labels = { film: 'Montando o filme', trailer: 'Montando o trailer', thumb: 'Gerando thumbnail', 'thumb-frame': 'Fazendo a thumbnail', 'thumb-text': 'Escrevendo na thumbnail', youtube: 'Salvando' }
      await runOp(id, labels[path[3]] ?? 'Trabalhando', () => outputs(id, path[3], body))
    } else return json(res, 404, { error: 'rota desconhecida' })

    return json(res, 200, view(loadProject(id)))
  } catch (e) {
    return json(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
}

export { saveProject }
