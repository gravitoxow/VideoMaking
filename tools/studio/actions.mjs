// Ações do Estúdio usadas tanto pela API (um clique) quanto pela produção completa (tools/studio/producer.mjs):
// Diretor, validação do que ele devolve, edição de planos e montagem das saídas finais.
import { directFrame, batchData, fingerprint } from './plans.mjs'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { findModel } from './videoModels.mjs'
import * as director from './director.mjs'
import { ROLE_OF } from './director.mjs'
import { SIZES, buildSrt, captionCues, continuityCuts, lintShots, spokenText, normalizeEditPlan, rescaleTimings, snapDuration } from './continuity.mjs'
import { assemble, assemblePlan, probe, thumbTitle, toThumbnail } from './edit.mjs'
import { generateImage } from './images.mjs'
import { listTextModels, resolveRoles } from './llm.mjs'
import { addSpend, dirOf, loadProject, patchProject, safePath, saveAsset, spent } from './project.mjs'
import { assertBudget, newShotId, setSupervisor } from './runner.mjs'
import { voiceId } from './sound.mjs'
import { getSettings } from './settings.mjs'

const FIRST_MODES = ['auto', 'exact', 'guided']
const FRAME_MODES = ['start_image', 'prev_last', 'none']
const ASPECTS = ['16:9', '9:16']
const LANGS = ['pt-BR', 'en', 'es', 'none']
export const STAGE_IDS = ['idea', 'script', 'bible', 'shots', 'images', 'videos', 'sound', 'edit', 'publish']
export const round = (n) => Math.round(n * 100) / 100
export const str = (v, max) => String(v ?? '').slice(0, max)

export const currentSpec = () => findModel(getSettings().videoModel)

/** Valida um plano vindo do Diretor ou criado à mão. Duração já no valor que o modelo aceita (tempos reescalados). */
export function normShot(x, p, spec) {
  const codes = new Set(p.refs.map((r) => r.code))
  const refs = [...new Set((Array.isArray(x.refs) ? x.refs : []).map(String))].filter((c) => codes.has(c))
  const mode = FRAME_MODES.includes(x.frameMode) ? x.frameMode : 'none'
  const raw = Number(x.duration) > 0 ? Number(x.duration) : 10
  const duration = snapDuration(spec, raw)
  return {
    id: newShotId(),
    title: str(x.title ?? 'Plano', 120) || 'Plano',
    summary: str(x.summary, 1000),
    scene: str(x.scene, 120),
    duration,
    refs,
    frameMode: mode,
    startImage: mode === 'start_image' ? { prompt: str(x.startImage?.prompt, 3000), refs: (Array.isArray(x.startImage?.refs) ? x.startImage.refs : refs).map(String).filter((c) => codes.has(c)) } : undefined,
    continuityNote: str(x.continuityNote, 1000),
    prompt: rescaleTimings(str(x.prompt, 6000), raw, duration),
    audio: x.audio !== false,
    size: SIZES.includes(x.size) ? x.size : '',
    camera: str(x.camera, 200),
    sound: str(x.sound, 400),
    endState: str(x.endState, 400),
    narration: str(x.narration, 600),
    speaker: codes.has(x.speaker) ? x.speaker : '',
    firstMode: FIRST_MODES.includes(x.firstMode) ? x.firstMode : 'auto',
    dialogue: str(x.dialogue, 1000),
    postNotes: str(x.postNotes, 1000),
    status: 'todo',
  }
}

const compact = (x, i) => ({ n: i + 1, title: x.title, scene: x.scene, duration: x.duration, frameMode: x.frameMode, size: x.size, summary: x.summary, endState: x.endState })

/** Identifica a versão do roteiro que recebeu a nota (mudou o texto, a nota deixa de valer). */
export const hashText = (t) => createHash('sha256').update(String(t ?? '').trim()).digest('hex').slice(0, 16)

/** Toda chamada de texto confere o orçamento do projeto antes e registra o custo real depois. */
function billingFor(id, what, model, action) {
  return {
    check(cost) {
      const q = loadProject(id)
      if (!q.budget.approvedAt && q.planningLimit === 0) throw new Error('O Diretor está desativado pelo teto zero.')
      if (q.budget.approvedAt) assertBudget(q, cost)
      else if (spent(q) + cost > (q.planningLimit ?? 0.5) + 1e-9) throw new Error('Limite de planejamento atingido. Ajuste o teto do Diretor ou edite os planos manualmente.')
    },
    record(cost, key, estimated) {
      patchProject(id, (q) => addSpend(q, 'llm', cost, what + (estimated ? ' (reserva estimada)' : ''), { key, model, stage: action, estimated }))
    },
  }
}

setSupervisor(async (p, sh, images) => {
  const models = await listTextModels()
  const roles = resolveRoles(models, getSettings())
  const model = [roles.fast, roles.smart].find((id) => models.some((m) => m.id === id && m.vision && m.priced))
  if (!model) throw new Error('nenhum modelo do Diretor aceita imagens')
  return director.supervise(p, { model, billing: billingFor(p.id, 'Supervisor visual', model, 'supervise') }, sh, images)
})

export async function directorAction(id, action, body = {}) {
  const p = loadProject(id)
  const models = await listTextModels()
  const roles = resolveRoles(models, getSettings())
  const spec = currentSpec()
  const st = { ...getSettings(), model: roles[ROLE_OF[action] ?? 'fast'], spec }
  if (action==='inspect' && !models.some(m=>m.id===st.model && m.vision)) throw new Error('Selecione um Diretor principal que aceite imagens.')
  const fb = str(body.feedback ?? (action==='shots' ? p.continuation?.feedback : ''), 20000)
  const what = { sequence:'Conversa sobre planos', resolve:'Correção de alertas', consult:'Conversa', inspect:'Análise visual', ideas: 'Diretor: ideias', develop: 'Diretor: logline', script: 'Diretor: roteiro', scriptReview: 'Diretor: revisão do roteiro', bible: 'Diretor: bíblia', shots: 'Diretor: lista de planos', shotsReview: 'Diretor: revisão de continuidade', editPlan: 'Editor: plano de montagem', publish: 'Diretor: pacote YouTube' }[action]
  if (!what) throw new Error(`ação desconhecida: ${action}`)
  st.billing = billingFor(id, what, st.model, action)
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
        q.story = director.cleanStory(r.data.story, q.story)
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
        q.scriptManual = false
        q.approved.script = false
        if (q.refs.length) q.stale = { ...q.stale, bible: 'O roteiro mudou depois que a bíblia foi criada. Confira se personagens e cenários ainda batem (ou refaça a bíblia).' }
        if (q.shots.length) q.stale = { ...q.stale, shots: 'O roteiro mudou depois da lista de planos. Replaneje os planos que ainda não foram gerados.' }
      })
      return {}
    }
    case 'scriptReview': {
      const r = await director.scriptReview(p, st)
      patchProject(id, (q) => {
        q.scriptReview = r.data.text
        q.scriptScore = r.data.score ? { ...r.data.score, script: hashText(q.script), at: Date.now() } : null
      })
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
            voice: str(x.voice, 300) || prev?.voice || '',
            voiceName: x.kind === 'character' ? voiceId(x.voiceName, prev?.voiceName || '') : '',
            voiceSample: prev?.voiceSample,
            image: prev?.image,
            baseImage: prev?.baseImage,
            // a imagem antiga continua, mas avisa se a descrição mudou
            imageOutdated: !!prev?.image && (prev.lock !== lock || prev.imagePrompt !== imagePrompt),
          })
        }
        q.refs = [...fresh, ...q.refs.filter((x) => !used.has(x.code) && x.baseImage)]
        q.approved.bible = false
        q.stale = { ...q.stale, bible: undefined, ...(q.shots.length ? { shots: 'A bíblia mudou depois da lista de planos. Confira os códigos dos planos (ou replaneje os que ainda não foram gerados).' } : {}) }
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
      patchProject(id, (q) => (q.editPlan = normalizeEditPlan({ ...r.data, look: { ...r.data.look, film: r.data.look?.film !== false } }, q.shots).plan))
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

/** Cortes do trailer apontam para o plano pelo id (reordenar planos não troca o corte de lugar). */
export function cleanTrailer(list, shots) {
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

export const EDITABLE_REF = ['name', 'kind', 'description', 'lock', 'imagePrompt', 'voice', 'voiceName']

/** Acha um item ou explica o que faltou (antes dava "Cannot set properties of undefined"). */
function must(list, pred, what) {
  const it = list.find(pred)
  if (!it) throw new Error(`${what} não existe mais (a página pode estar desatualizada: recarregue).`)
  return it
}
export const refOf = (p, code) => must(p.refs, (x) => x.code === code, `A referência ${code}`)
export const shotOf = (p, sid) => must(p.shots, (x) => x.id === sid, 'Este plano')

const EDITABLE_SHOT = ['title', 'summary', 'scene', 'duration', 'refs', 'frameMode', 'startImage', 'continuityNote', 'prompt', 'audio', 'dialogue', 'postNotes', 'size', 'camera', 'sound', 'endState', 'narration', 'speaker', 'firstMode']
// mudar estes campos num plano já gerado pede "Refazer" para valer
export const AFFECTS_VIDEO = ['duration', 'refs', 'frameMode', 'startImage', 'prompt', 'audio', 'dialogue', 'size', 'camera', 'sound', 'speaker', 'firstMode']

/** Valida a edição de um plano com as mesmas regras de um plano novo (duração do modelo, modo de quadro conhecido, refs existentes). */
export function cleanShotPatch(body, p, spec) {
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
    else if (k === 'size') out.size = SIZES.includes(v) ? v : ''
    else if (k === 'speaker') out.speaker = codes.has(v) ? v : ''
    else if (k === 'firstMode') out.firstMode = FIRST_MODES.includes(v) ? v : 'auto'
    else out[k] = str(v, k === 'prompt' ? 6000 : 1000)
  }
  return out
}

export function applySequence(p,entry){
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

export function cleanIdea(b) {
  const out = {}
  if (typeof b.text === 'string') out.text = str(b.text, 8000)
  if (ASPECTS.includes(b.aspect)) out.aspect = b.aspect
  if (b.targetSeconds !== undefined) out.targetSeconds = Math.max(10, Math.min(900, Math.round(Number(b.targetSeconds) || 60)))
  if (typeof b.tone === 'string') out.tone = str(b.tone, 120)
  if (LANGS.includes(b.language)) out.language = b.language
  if (typeof b.logline === 'string') out.logline = str(b.logline, 600)
  if (typeof b.premise === 'string') out.premise = str(b.premise, 2000)
  if (typeof b.voiceover === 'boolean') out.voiceover = b.voiceover
  return out
}

export function cleanPublish(b, p) {
  const out = {}
  for (const [k, max] of [['youtubeTitle', 100], ['description', 5000], ['hashtags', 200], ['thumbPrompt', 2000], ['thumbText', 40], ['pinnedComment', 500]]) if (typeof b[k] === 'string') out[k] = str(b[k], max)
  if (Array.isArray(b.tags)) out.tags = b.tags.map((t) => str(t, 60)).filter(Boolean).slice(0, 25)
  if (Array.isArray(b.thumbRefs)) out.thumbRefs = b.thumbRefs.map(String).filter((c) => p.refs.some((r) => r.code === c))
  if (Array.isArray(b.trailerPlan)) out.trailerPlan = cleanTrailer(b.trailerPlan, p.shots)
  return out
}

const UPLOAD_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg' }

export function saveDataUrl(id, folder, name, dataUrl, kind = 'image') {
  const m = String(dataUrl).match(/^data:([^;,]+);base64,(.*)$/s)
  if (!m) throw new Error('Arquivo inválido.')
  const ext = UPLOAD_TYPES[m[1].toLowerCase()]
  // antes, qualquer tipo virava ".bin" e só falhava lá na frente (ex.: foto HEIC do celular como referência)
  if (!ext || !m[1].startsWith(kind)) throw new Error(kind === 'image' ? 'Envie a imagem em PNG, JPG ou WEBP.' : 'Envie a trilha em MP3, WAV, M4A ou OGG.')
  return saveAsset(id, folder, `${name}.${ext}`, Buffer.from(m[2], 'base64'))
}

const clipPath = (id, sh) => (sh?.clip ? join(dirOf(id), sh.clip) : null)

/** Linha do tempo do filme: cartelas e planos na ordem, com quem é dono de cada trecho. */
function timeline(p, plan) {
  const items = []
  const owners = []
  const push = (item, owner = null) => {
    items.push(item)
    owners.push(owner)
  }
  if (plan.titleCard) push({ card: plan.titleCard, seconds: plan.titleCard.seconds, transition: 'cut' })
  for (const c of continuityCuts(plan.clips, p.shots)) {
    const sh = p.shots.find((x) => x.id === c.shotId)
    // depois da cartela de abertura, entra com mergulho no preto (fica com cara de abertura de filme)
    const transition = items.length ? (owners.at(-1) === null && c.transition === 'cut' ? 'fade' : c.transition) : 'cut'
    push(
      { file: clipPath(p.id, sh), from: c.from || 0, to: c.to ?? undefined, transition, seam: !!c.seam, group: (sh.scene ?? '').trim().toLowerCase(), tsec: transition === 'fade' && !c.seam ? Math.max(0.8, c.transitionSec) : c.transitionSec },
      sh,
    )
  }
  if (plan.endCard) push({ card: plan.endCard, seconds: plan.endCard.seconds, transition: 'fade', tsec: 0.8 })
  return { items, owners }
}

export async function outputs(id, what, body = {}) {
  const p = loadProject(id)
  const dir = join(dirOf(id), 'final')
  mkdirSync(dir, { recursive: true })
  const fileIn = (rel) => (rel && existsSync(join(dirOf(id), rel)) ? join(dirOf(id), rel) : undefined)
  const musicFile = fileIn(p.outputs.music)
  if (what === 'film') {
    const missing = p.shots.map((x, i) => (x.clip && existsSync(clipPath(id, x)) ? null : i + 1)).filter(Boolean)
    if (!p.shots.length || missing.length) throw new Error(`Faltam vídeos dos planos: ${missing.join(', ') || 'nenhum plano'}.`)
    const { plan } = normalizeEditPlan(p.editPlan ?? { fade: 0.6, music: { volume: 0.25 }, look: { film: true } }, p.shots)
    const { items, owners } = timeline(p, plan)
    const codes = p.refs.map((r) => r.code)
    // falas e narração no tempo em que cada plano caiu no filme montado
    const captions = (spans) =>
      owners.flatMap((sh, i) => {
        if (!sh) return []
        const spoken = spokenText(sh, codes)
        const told = sh.narrationAudio?.text ?? ''
        return [spoken && { ...spans[i], text: spoken }, !spoken && told && { ...spans[i], text: told }].filter(Boolean)
      })
    const narration = owners.flatMap((sh, i) => {
      const file = fileIn(sh?.narrationAudio?.file)
      return file ? [{ file, item: i, seconds: sh.narrationAudio.seconds }] : []
    })
    const out = join(dir, 'filme.mp4')
    const res = ['480p', '720p', '1080p'].includes(body.resolution) ? body.resolution : '1080p'
    const r = await assemblePlan(items, out, {
      aspect: p.idea.aspect, resolution: res, look: plan.look, matchColor: plan.matchColor, narration,
      captions: plan.burnSubtitles ? (spans) => captionCues(captions(spans)) : undefined,
      fade: Math.min(2, Math.max(0, Number(body.fade ?? plan.fade ?? 0.6) || 0)),
      music: musicFile, musicVolume: Number(body.musicVolume ?? plan.music.volume ?? 0.25),
    })
    const srt = buildSrt(captions(r.spans))
    if (srt) writeFileSync(join(dir, 'legendas.srt'), srt)
    patchProject(id, (q) => {
      q.outputs.film = { file: 'final/filme.mp4', duration: r.duration, at: Date.now(), resolution: res, notes: r.notes }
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
      if (!file || !existsSync(file)) throw new Error(`O plano "${sh?.title ?? '?'}" do trailer não tem vídeo.`)
      const d = (await probe(file)).duration
      const from = Math.max(0, Math.min(Number(c.from) || 0, d - 0.5))
      segs.push({ file, from, to: Math.min(d, Math.max(from + 0.5, Number(c.to) || from + 2)), transition: 'cut' })
    }
    segs.push({ card: { text: p.title, sub: '' }, seconds: 2.5, transition: 'fade', tsec: 0.6 })
    const out = join(dir, 'trailer.mp4')
    const look = normalizeEditPlan(p.editPlan ?? { look: { film: true } }, p.shots).plan.look
    const r = await assemble(segs, out, { aspect: p.idea.aspect, resolution: '1080p', fade: 0.3, look, music: musicFile, musicVolume: 0.45 })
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
    // grátis: usa um quadro que já existe (imagem de partida, último quadro de um plano ou referência)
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
  } else if (what === 'thumb-title') {
    // o mesmo título, escrito pelo motor de vídeo (a produção completa não depende da tela aberta)
    const base = fileIn(p.outputs.thumb?.base)
    if (!base) throw new Error('Faça a thumbnail primeiro.')
    const title = str(body.text, 40)
    await thumbTitle(base, join(dir, 'thumbnail.jpg'), title)
    patchProject(id, (q) => (q.outputs.thumb = { ...q.outputs.thumb, at: Date.now(), text: title }))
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

