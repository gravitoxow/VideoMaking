import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { startServer } = await import('../server/server.mjs')
const { completion } = await import('../tools/studio/llm.mjs')
const { run, probe } = await import('../tools/studio/edit.mjs')
const { splitTime, batchData } = await import('../tools/studio/plans.mjs')
const { findModel } = await import('../tools/studio/videoModels.mjs')
const server = await startServer({ distDir: dir, port: 0, token: 'test' })
const url = 'http://127.0.0.1:' + server.address().port + '/local-api/studio/projects'
const request = globalThis.fetch
const replies = [],
  calls = []
globalThis.fetch = async (path, opts) => {
  if(path.endsWith('/models?output_modalities=image')) return Response.json({data:['meta/muse-image-2','bytedance-seed/seedream-5-5'].map(id=>({id,architecture:{output_modalities:['image'],input_modalities:['text','image']}}))})
  if (path.endsWith('/videos/models')) return Response.json({ data: [] })
  if (path.endsWith('/models'))
    return Response.json({
      data: [{id:'deepseek/deepseek-v4.1-flash-1214',supported_parameters:['reasoning'],pricing:{prompt:'0.000001',completion:'0.000002'}},{ id: 'google/gemini-flash', pricing: { prompt: '0.0000003', completion: '0.0000025' }, architecture: { input_modalities: ['image', 'text'] } }],
    })
  assert.ok(path.endsWith('/chat/completions'))
  calls.push(JSON.parse(opts.body))
  return Response.json({ usage: { cost: 0.012 }, choices: [replies.shift()] })
}
after(() => {
  globalThis.fetch = request
  server.close()
})
async function api(path = '', body = {}, method = 'POST', expected = 200) {
  const res = await request(url + path, {
    method,
    headers: { 'x-vm-session': 'test', 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })
  const data = await res.json()
  assert.equal(res.status, expected, JSON.stringify(data).slice(0, 250))
  return data
}
test('Diretor lê partes de texto sem expor raciocínio e distingue falhas', () => {
  const read = (message, finish_reason) => completion({ choices: [{ message, finish_reason }] }, 'mock', 0.01)
  assert.equal(
    read({
      content: [
        { type: 'reasoning', text: 'interno' },
        { type: 'text', text: 'abc' },
        { type: 'output_text', text: 'd' },
      ],
    }).text,
    'abcd',
  )
  assert.throws(() => read({ content: null }, 'length'), /tokens/)
  assert.throws(() => read({ content: null }, 'content_filter'), /bloqueada/)
  assert.throws(() => read({ content: ' ', reasoning: 'interno' }), /raciocínio/)
  assert.throws(() => read({ content: null }), /vazia/)
  assert.throws(() => batchData({ shots: [{}] }), /inválido/)
  assert.deepEqual(splitTime(60, findModel('alibaba/happywan')), [15, 15, 15, 15])
})
test('sessão desktop, orçamento e retomada após resposta sem texto', async () => {
  assert.equal((await request(url)).status, 403)
  const p = await api()
  assert.ok(p.estimate.total >= 3)
  const base = '/' + p.id
  await api(base + '/fields', { script: 'CENA 1 — Passos na areia.', planningLimit: 0 }, 'PUT')
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 0)
  await api(base + '/fields', { planningLimit: 0.5 }, 'PUT')
  const part = (prompt, more) => ({ message: { content: [{ type: 'text', text: JSON.stringify({ shots: [{ prompt, duration: 10 }], more }) }] } })
  replies.push(part('primeiro', true), { message: { content: null }, finish_reason: 'length' }, part('segundo', false))
  const plan = () => api(base + '/director/shots')
  const partial = (await plan()).project
  assert.equal(partial.shots[0].prompt, 'primeiro')
  assert.ok(partial.continuation)
  await api(base + '/fields', { approved: { shots: true } }, 'PUT', 400)
  const err = await api(base + '/director/shots', {}, 'POST', 400)
  assert.match(err.error, /tokens/)
  assert.equal(calls.length, 2)
  const q = (await plan()).project
  assert.deepEqual(
    q.shots.map((x) => x.prompt),
    ['primeiro', 'segundo'],
  )
  assert.match(calls.at(-1).messages[0].content,/MÁXIMO 1 blocos/)
  assert.equal(q.spent, 0.036)
  assert.equal(q.pendingPlan, undefined)
  assert.equal(calls.length, 3)
  replies.push({ message: { content: '{oops' } })
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 4)
  assert.equal((await api(base, {}, 'GET')).shots.length, 2)
  await api(base + '/budget', { limit: 0.05 })
  await api(base + '/director/shots', {}, 'POST', 400)
  assert.equal(calls.length, 4)
})
test('plano manual, restauração de takes e exportação sem chamada paga', async () => {
  const before = calls.length
  const base = '/' + (await api()).id
  await api(base + '/fields', { idea: { text: 'Uma luz aparece.', targetSeconds: 10 } }, 'PUT')
  await api(base + '/director/local', {}, 'POST', 400)
  const p = await api(base + '/shots', { title: 'Primeiro plano', prompt: 'A light appears', duration: 10 })
  assert.equal(p.shots.length, 1)
  const id = p.shots[0].id
  const path = base + '/shots/' + id
  const png = join(dir, 'start.png')
  await run(['-f', 'lavfi', '-i', 'testsrc=size=320x180', '-frames:v', '1', png])
  await api(path + '/upload-start', { activate: true, dataUrl: 'data:image/png;base64,' + readFileSync(png).toString('base64') })
  await api(path + '/production', { model: 'local' }, 'POST', 400)
  const { patchProject, dirOf } = await import('../tools/studio/project.mjs')
  const first = 'clips/first.mp4'
  for (const name of [first, 'clips/second.mp4'])
    await run(['-f', 'lavfi', '-i', 'color=blue:s=320x180:r=24:d=10', '-pix_fmt', 'yuv420p', join(dirOf(p.id), name)])
  patchProject(p.id, (q) =>
    Object.assign(q.shots[0], { clip: 'clips/second.mp4', status: 'done', clipDuration: 10, takes: [{ clip: first, clipDuration: 10 }] }),
  )
  const restored = await api(path + '/restore', { clip: first })
  assert.equal(restored.shots[0].clip, first)
  const film = await api(base + '/make/film', { resolution: '480p' })
  const info = await probe(join(dir, 'studio', p.id, film.outputs.film.file))
  assert.ok(info.duration > 9.8)
  assert.equal(calls.length, before)
  replies.push({ message: { content: JSON.stringify({ reply: 'Luz consistente', prompt: '' }) } })
  const review = await api(base + '/director/inspect', { shotId: id })
  assert.equal(review.project.shots[0].analysis, 'Luz consistente')
  assert.equal(calls.at(-1).messages[1].content.length, 4)
})

test('recuperação de arquivo inválido bloqueia novos gastos e conserva referências reutilizadas', async () => {
  const a = await api()
  const b = await api()
  const src = '/' + a.id
  const dst = '/' + b.id
  await api(src + '/refs', { code: 'ATOR' })
  await api(src + '/budget', { limit: 1 })
  replies.push({
    message: {
      images: [
        { image_url: { url: 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' } },
      ],
    },
  })
  const result = await api(src + '/refs/ATOR/generate')
  assert.equal(result.spent, 0.012)
  const reused = await api(dst + '/reuse', { project: a.id, code: 'ATOR' })
  assert.equal(reused.spent, 0)
  assert.equal(reused.refs[0].code, 'ATOR')
  await api(dst + '/budget', { limit: 1 })
  await api(dst + '/fields', { memory: 'Teste' }, 'PUT')
  writeFileSync(join(dir, 'studio', b.id, 'project.json'), '{')
  const recovered = await api(dst, {}, 'GET')
  assert.equal(recovered.recovered, true)
  assert.equal(recovered.budget.approvedAt, null)
  assert.equal(recovered.planningLimit, 0)
  assert.equal(recovered.refs[0].code, 'ATOR')
  const before = calls.length
  await api(dst + '/director/ideas', {}, 'POST', 400)
  assert.equal(calls.length, before)
})

test('0.9.0 recupera lote oculto uma vez, preserva centavos e conclui com IA e bíblia', async () => {
  const { fingerprint, recoverPlan } = await import('../tools/studio/plans.mjs')
  const { patchProject } = await import('../tools/studio/project.mjs')
  const p = await api()
  const base = '/' + p.id
  const before = calls.length
  const template = (await api(base + '/shots', { title: 'Plano 1', duration: 15 })).shots[0]
  assert.equal(template.origin, 'manual')
  delete template.origin // A versão 0.9.0 não registrava a origem.
  patchProject(p.id, (q) => {
    q.idea.text = 'Uma luz muda a paisagem'
    q.script = 'Começo, virada e desfecho.'
    q.shotNotes = 'Rascunho local sem IA. Revise.'
    q.spendLog = [
      { kind: 'llm', usd: 0.00044154 },
      { kind: 'llm', usd: 0.00423418 },
    ]
    q.refs = ['character', 'location'].map((kind, i) => ({ code: 'REF' + i, kind, name: 'Ref' + i, lock: 'test', imagePrompt: 'reference ' + i }))
    q.shots = [1, 2, 3, 4].map((i) => ({
      ...template,
      id: 'old' + i,
      title: 'Plano ' + i,
      summary: q.idea.text,
      prompt: q.idea.text + ' Natural motion, stable framing, precise gestures and consistent screen direction.',
    }))
    q.pendingPlan = {
      hash: fingerprint(q, 'alibaba/happywan', ''),
      shots: [12, 10, 10, 12].map((duration, i) => ({
        ...template,
        id: 'new' + i,
        duration,
        summary: 'Cena ' + i,
        prompt: 'Action ' + i,
        title: 'Cena ' + i,
        frameMode: i === 1 ? 'prev_last' : 'start_image',
        refs: ['REF0', 'REF1'],
      })),
    }
    const manual = structuredClone(q)
    manual.shots[0].origin = 'manual'
    manual.pendingPlan.hash = fingerprint(manual, 'alibaba/happywan', '')
    assert.equal(recoverPlan(manual, 'alibaba/happywan'), false)
    assert.equal(manual.shots[0].title, 'Plano 1')
  })
  for (let i = 0; i < 2; i++) {
    const recovered = await api(base, {}, 'GET')
    assert.equal(recovered.shots.length, 4)
    assert.equal(recovered.shots[0].title, 'Cena 0')
    assert.equal(recovered.spent, 0.00467572)
    assert.equal(recovered.estimate.uncovered, 16)
    assert.equal(recovered.estimate.missingStarts, 3)
    assert.equal(recovered.estimate.total, 3.2)
  }
  assert.equal(calls.length, before)
  replies.push({ message: { content: JSON.stringify({ shots: [{ prompt: 'Action 0', duration: 10 }] }) } })
  await api(base + '/director/shots', {}, 'POST', 400)
  replies.push({
    message: {
      content: JSON.stringify({
        shots: [
          { prompt: 'Final', summary: 'Luz', duration: 8 },
          { prompt: 'End', summary: 'Fim', duration: 8 },
        ],
        more: false,
      }),
    },
  })
  const final = (await api(base + '/director/shots')).project
  assert.equal(final.shots.length, 6)
  assert.equal(final.continuation, undefined)
  assert.match(calls.at(-1).messages[1].content, /16s para concluir/)
  await api(base + '/fields', { approved: { shots: true } }, 'PUT')
  await api(base + '/budget', { limit: 5 })
  for (let i = 0; i < 2; i++) replies.push({ message: { images: [{ image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }] } })
  let result = await api(base + '/run', { task: 'images', refsOnly: true })
  for (let i = 0; result.active && i < 50; i++) {
    await delay(50)
    result = await api(base, {}, 'GET')
  }
  assert.equal(result.estimate.missingRefs, 0)
  assert.equal(result.estimate.missingStarts, 3)
  assert.equal(calls.length, before + 4)
  assert.match(JSON.stringify(calls.at(-2)), /character sheet.*front view.*side profile.*close-up/)
  const {planShot}=await import('../tools/studio/runner.mjs')
  const shot=result.shots[0]
  for(const frameMode of ['start_image','prev_last','none']){
    const plan=planShot(result,{...shot,frameMode,prompt:'[[REF0]] moves'},findModel('alibaba/happywan'))
    assert.equal(plan.sent.length,frameMode==='none'?2:0)
    if(frameMode!=='none') assert.doesNotMatch(plan.prompt,/Image 1/)
  }
  replies.push({message:{images:[{image_url:{url:'data:image/png;base64,iVBORw0KGgo='}}]}})
  const edited=await api(base+'/refs/REF0/generate',{change:'Camisa azul'})
  assert.match(JSON.stringify(calls.at(-1)),/Camisa azul/)
  assert.match(JSON.stringify(calls.at(-1)),/data:image/)
  assert.equal(edited.refs[1].image,result.refs[1].image)
  replies.push({message:{content:JSON.stringify({reply:'Encurtei',duration:5,dialogue:'Oi',prompt:'She says "Oi"'})}})
  const proposal=(await api(base+'/director/consult',{shotId:shot.id,feedback:'Encurte e diga Oi'})).project.shots[0]
  assert.equal(proposal.duration,shot.duration)
  const applied=await api(base+'/shots/'+shot.id,proposal.thread.at(-1),'PUT')
  assert.equal(applied.shots[0].duration,5)
  assert.equal(applied.shots[0].dialogue,'Oi')
  const {saveSettings,getSettings,frameSettings}=await import('../tools/studio/settings.mjs')
  const {refreshImages}=await import('../tools/studio/llm.mjs')
  assert.equal((await refreshImages()).length,2)
  const original=getSettings()
  assert.equal(frameSettings(original),original)
  saveSettings({frameProvider:'openrouter',frameModel:'meta/muse-image-2',frameCostUsd:0.11})
  try {
    const priced=await api(base,{},'GET')
    assert.equal(priced.estimate.images,0.33)
    replies.push({message:{images:[{image_url:{url:'data:image/png;base64,iVBORw0KGgo='}}]}})
    await api(base+'/shots/'+shot.id+'/start-frame')
    const sent=calls.at(-1)
    assert.equal(sent.model,'meta/muse-image-2')
    assert.deepEqual(sent.modalities,['image'])
    assert.match(JSON.stringify(sent),/fixed floor plan/)
    assert.equal(getSettings().imageModelOpenrouter,original.imageModelOpenrouter)
  } finally {saveSettings(original)}
})

test('catálogo separa geração, edição e modelos que apenas leem imagens', async()=>{
  const {imageOptions}=await import('../tools/studio/llm.mjs')
  const rows=imageOptions([
    {id:'vision',architecture:{input_modalities:['image'], output_modalities:['text']}},
    {id:'draw',architecture:{input_modalities:['text'],output_modalities:['image']}},
    {id:'edit',created:10,architecture:{input_modalities:['text','image'],output_modalities:['text','image']}}
  ])
  assert.deepEqual(rows.map(m=>[m.id,m.references,m.text]),[['edit',true,true],['draw',false,false]])
})

test('DeepSeek recupera planos completos, mantém a cobrança única e usa o Diretor atual no chat',async()=>{
  const {saveSettings,getSettings}=await import('../tools/studio/settings.mjs')
  const old=getSettings()
  const model='deepseek/deepseek-v4.1-flash-1214'
  const base='/'+(await api()).id
  await api(base+'/fields',{script:'Interior. A luz muda.'},'PUT')
  const before=calls.length
  try{
    saveSettings({directorSmart:model,directorFast:'google/gemini-flash'})
    const shot={title:'A luz',prompt:'Shot 1 [0-10s] A lamp shaped like a "}"',duration:10,scene:'Sala',frameMode:'prev_last'}
    replies.push({finish_reason:'length',message:{content:'{"shots":['+JSON.stringify(shot)+',{"duration":1,"prompt":"parcial'}})
    const p=(await api(base+'/director/shots')).project
    assert.equal(calls.length,before+1)
    assert.equal(calls.at(-1).reasoning.enabled,false)
    assert.match(calls.at(-1).messages[0].content,/MÁXIMO 2 blocos/)
    assert.ok(p.continuation)
    assert.equal(p.shots.length,1)
    assert.equal(p.shots[0].frameMode,'none')
    assert.equal(p.spendLog[0].model,model)
    replies.push({message:{content:'{"reply":"Tudo certo."}'}})
    await api(base+'/director/consult',{shotId:p.shots[0].id,feedback:'O que acha?'})
    assert.equal(calls.at(-1).model,model)
    saveSettings({directorSmart:'google/gemini-flash',directorFast:model})
    replies.push({message:{content:'{"reply":"Mudou."}'}})
    const q=(await api(base+'/director/consult',{shotId:p.shots[0].id,feedback:'E agora?'})).project
    assert.equal(calls.at(-1).model,'google/gemini-flash')
    assert.equal(q.spendLog.at(-1).model,'google/gemini-flash')
    assert.equal(q.spent,0.036)
    replies.push({message:{content:'{"reply":"Ajustado","changes":[{"n":1,"patch":{"duration":5}}]}'}})
    const changed=(await api(base+'/director/sequence',{feedback:'Ajuste o tempo.'})).project
    assert.ok(changed.canApplySequence)
    await api(base+'/shots/'+p.shots[0].id,{summary:'Mudança manual'},'PUT')
    await api(base+'/sequence/apply',{},'POST',400)
    assert.equal((await api(base,{},'GET')).shots[0].summary,'Mudança manual')
    replies.push({message:{content:'{"reply":"Ajustado","changes":[{"n":1,"patch":{"duration":5}}]}'}})
    const revised=(await api(base+'/director/resolve')).project
    assert.equal(revised.shots[0].duration,5)
    assert.ok(revised.canUndoSequence)
    assert.equal((await api(base+'/sequence/undo')).shots[0].duration,10)
    assert.equal(calls.length,before+5)
  }finally{saveSettings(old)}
})

test('o rosto da Bíblia vai para a ficha e para a correção da imagem',async()=>{
  const base='/'+(await api()).id
  await api(base+'/budget',{limit:4})
  await api(base+'/refs',{code:'ANA',kind:'character'})
  const dataUrl='data:image/png;base64,iVBORw0KGgo='
  await api(base+'/refs/ANA/upload',{as:'base',dataUrl})
  for (const change of ['','Mude o casaco']){
    replies.push({message:{images:[{image_url:{url:dataUrl}}]}})
    const result=await api(base+'/refs/ANA/generate',{change})
    const parts=calls.at(-1).messages[0].content
    assert.equal(parts.length,change?3:2)
    assert.equal(parts.at(-1).image_url.url,dataUrl)
    assert.match(parts[0].text,/IDENTITY PRIORITY|authoritative face/)
    assert.equal(result.spendLog.at(-1).stage,'element')
    assert.ok(result.spendLog.at(-1).model)
  }
  const shot=(await api(base+'/shots',{refs:['ANA'],frameMode:'start_image',summary:'Sala'})).shots[0]
  replies.push({message:{images:[{image_url:{url:dataUrl}}]}})
  await api(base+'/shots/'+shot.id+'/start-frame')
  const content=calls.at(-1).messages[0].content
  assert.equal(content.length,3)
  assert.match(content[0].text,/Image 2 is the authoritative face photo of ANA/)
  assert.equal(content[2].image_url.url,dataUrl)
})

test('decisão de continuidade evita quadro incompatível e herança após corte',async()=>{
  const {directFrame}=await import('../tools/studio/plans.mjs')
  const shot=(mode,scene='Sala')=>({frameMode:mode,scene,prompt:'Wide shot',refs:['ANA']})
  const prior=shot('none')
  assert.equal(directFrame(shot('prev_last'),[prior]).frameMode,'prev_last')
  assert.equal(directFrame(shot('prev_last','Rua'),[prior]).frameMode,'none')
  assert.equal(directFrame(shot('start_image'),[],{frames:[],refImages:2}).frameMode,'none')
  assert.equal(directFrame(shot('none'),[],{frames:['first_frame'],refImages:0}).frameMode,'start_image')
  assert.equal(directFrame(shot('prev_last'),Array.from({length:3},()=>shot('prev_last'))).frameMode,'none')
})
