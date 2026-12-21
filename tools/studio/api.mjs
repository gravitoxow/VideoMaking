// API HTTP do Estúdio (usada pelo app React). Só aceita conexões do próprio computador.
import { fingerprint, recoverPlan, offers, restore, splitTime } from './plans.mjs'
import { existsSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { writeEnvValue } from '../lib/core.mjs'
import { readJsonBody, sendFile, sendJson } from '../lib/http.mjs'
import { describeModels, findModel, fit, loadVideoModels, priceFor, cachedModels } from './videoModels.mjs'
import { AFFECTS_VIDEO, EDITABLE_REF, STAGE_IDS, applySequence, cleanIdea, cleanPublish, cleanShotPatch, currentSpec, directorAction, hashText, normShot, outputs, refOf, round, saveDataUrl, shotOf, str } from './actions.mjs'
import { allowedDurations, fileSlug, lintShots, normalizeEditPlan, rescaleTimings, snapDuration } from './continuity.mjs'
import { probe } from './edit.mjs'
import { refreshImages, imageCatalog, describeText, listTextModels, picks, resolveRoles } from './llm.mjs'
import { copyInto, newId, createProject, defaultProject, deleteProject, listProjects, loadProject, patchProject, remaining, safePath, saveProject, spent } from './project.mjs'
import { busyLabel, genRefImage, genStartFrame, isActive, needsStartFrame, pause, planShot, reconcile, runOp, start } from './runner.mjs'
import { cancelProduction, genMusic, genNarration, genVoiceSample, produce, productionEstimate, productionSteps } from './producer.mjs'
import { VOICES } from './sound.mjs'
import { cleanStory } from './director.mjs'
import { frameSettings, getSettings, hasGeminiKey, saveSettings } from './settings.mjs'

const json = sendJson
const readBody = (req) => readJsonBody(req, 40e6)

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
  // sugestão de orçamento: o que já foi gasto + o que falta + 15% de folga (refazer um plano ou outro)
  const suggested = Math.max(1, Math.ceil((already + (planned + images) * 1.15) * 2) / 2)
  return {
    ...p, quotes,
    spendLog:p.spendLog.map(e=>e.model||!legacyModels.has(e.key)?e:{...e,model:legacyModels.get(e.key)}),
    sequenceUndo:undefined,
    scriptScore: p.scriptScore && { ...p.scriptScore, outdated: p.scriptScore.script !== hashText(p.script) },
    canUndoSequence:!!p.sequenceUndo && p.sequenceUndo.hash===fingerprint(p,spec?.id,''),
    canApplySequence:!!p.sequenceThread?.at(-1)?.changes?.length && !p.sequenceThread.at(-1).applied && p.sequenceThread.at(-1).hash===fingerprint(p,spec?.id,''),
    spent: already,
    remaining: p.budget.limit ? remaining(p) : 0,
    active: isActive(p.id),
    busy: busyLabel(p.id),
    steps: productionSteps(p),
    lint: lintShots(p, spec, x=>x.videoModel?findModel(x.videoModel):spec),
    durations: allowedDurations(spec),
    estimate: { priceUnknown, videos, videosAll, images, total: planned + images, byKind, suggested, missingRefs, missingStarts, uncovered, forecast, full: productionEstimate(p, planned, images, s), uncertain:p.shots.some(x=>x.uncertain) },
  }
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
      return json(res, 200, { settings: getSettings(), hasGeminiKey: hasGeminiKey(), voices: VOICES })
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
      // o que vai ser enviado de verdade para este plano (prompt final com descrição fixa e estilo)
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
        if (body.story && typeof body.story === 'object') p.story = cleanStory(body.story, p.story ?? {})
        if (body.sound && typeof body.sound === 'object')
          for (const [k, max] of [['narratorVoice', 40], ['narratorStyle', 300], ['musicPrompt', 1000]]) if (typeof body.sound[k] === 'string') p.sound = { ...p.sound, [k]: str(body.sound[k], max) }
        if (typeof body.script === 'string') {
          if (body.script !== p.script && p.approved.bible && p.refs.length) p.stale = { ...p.stale, bible: 'O roteiro mudou depois que a bíblia foi aprovada. Confira se personagens e cenários ainda batem.' }
          if (body.script !== p.script) p.scriptManual = !!body.script.trim()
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
      } else if (code && act === 'voice' && m === 'POST') {
        busy()
        if (typeof body.dataUrl === 'string') {
          const rel = saveDataUrl(id, 'assets', `${code}-voz-${Date.now().toString(36)}`, body.dataUrl, 'audio')
          const { duration } = await probe(safePath(id, rel))
          if (duration < 2 || duration > 45) throw new Error('A amostra de voz precisa ter entre 2 e 45 segundos.')
          patchProject(id, (p) => (refOf(p, code).voiceSample = rel))
        } else if (body.clear) patchProject(id, (p) => void delete refOf(p, code).voiceSample)
        else await runOp(id, `Criando a voz de ${code}`, () => genVoiceSample(id, code))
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
          // planos que não vieram na lista vão para o fim (nunca some um plano já pago por um pedido incompleto)
          p.shots = [...new Set([...next, ...p.shots.filter((x) => !next.includes(x))])]
        })
      } else if (sid === 'fit' && m === 'POST') {
        // ajusta a duração dos planos ainda não gerados ao que o modelo aceita, reescalando os tempos do prompt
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
          if (s.status === 'running') throw new Error('Este plano está gerando agora. Espere terminar para editar.')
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
          supervisor: body.supervisor !== false,
          autoRedo: !!body.autoRedo,
        }
      })
    } else if (sub === 'run' && m === 'POST') {
      const task = body.task === 'images' ? 'images' : 'videos'
      if (body.redoShot !== undefined) shotOf(loadProject(id), String(body.redoShot))
      start(id, task, { refsOnly:task==='images'&&body.refsOnly===true, redoShot: body.redoShot === undefined ? undefined : String(body.redoShot) })
    } else if (sub === 'produce' && m === 'POST') {
      if (path[3] === 'cancel') {
        busy()
        cancelProduction(id)
      } else produce(id, body)
    } else if (sub === 'narration' && m === 'POST') {
      busy()
      await runOp(id, 'Gravando a narração', () => genNarration(id, { shotId: body.shotId ? shotOf(loadProject(id), String(body.shotId)).id : undefined, force: !!body.force }))
    } else if (sub === 'music' && path[3] === 'generate' && m === 'POST') {
      busy()
      await runOp(id, 'Compondo a trilha', () => genMusic(id))
    } else if (sub === 'music' && path[3] === 'clear' && m === 'POST') {
      busy()
      patchProject(id, (p) => {
        delete p.outputs.music
      })
    } else if (sub === 'pause' && m === 'POST') {
      pause(id)
    } else if (sub === 'music' && m === 'POST') {
      const rel = saveDataUrl(id, 'assets', `music-${Date.now().toString(36)}`, body.dataUrl, 'audio')
      patchProject(id, (p) => (p.outputs.music = rel))
    } else if (sub === 'accept' && m === 'POST') {
      patchProject(id, (p) => {
        const s = shotOf(p, String(body.shotId))
        if (s.review) s.review = { ...s.review, ok: true, accepted: true }
      })
    } else if (sub === 'make' && m === 'POST') {
      busy()
      const labels = { 'thumb-title': 'Escrevendo na thumbnail', film: 'Montando o filme', trailer: 'Montando o trailer', thumb: 'Gerando thumbnail', 'thumb-frame': 'Fazendo a thumbnail', 'thumb-text': 'Escrevendo na thumbnail', youtube: 'Salvando' }
      await runOp(id, labels[path[3]] ?? 'Trabalhando', () => outputs(id, path[3], body))
    } else return json(res, 404, { error: 'rota desconhecida' })

    return json(res, 200, view(loadProject(id)))
  } catch (e) {
    return json(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
}

export { saveProject }
