// API do Estúdio de verdade (sem OpenRouter): validações, arquivos, continuidade e retomada depois de fechar o app.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { localApi } = await import('../tools/lib/localApi.mjs')
const { genShot } = await import('../tools/studio/runner.mjs')
const { loadProject, patchProject } = await import('../tools/studio/project.mjs')
const { createServer } = await import('node:http')
const server = createServer((req, res) => localApi(req, res, () => ((res.statusCode = 404), res.end())))
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
after(() => server.close())

const APP = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' }

function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body)
    const req = request({ host: '127.0.0.1', port, method, path: `/local-api/studio${path}`, headers: { 'content-type': 'application/json', ...APP } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        let json = null
        try {
          json = JSON.parse(buf.toString('utf8'))
        } catch {
          /* não é JSON */
        }
        resolve({ status: res.statusCode, headers: res.headers, json, buf })
      })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const LONG = 'Medium shot, slow push in, warm practical light, dust in the air, quiet street at night, the robot moves carefully.'

const created = await call('POST', '/projects', { title: 'A Última Luz' })
const id = created.json.id

test('cria o projeto com checagem, durações do modelo e estimativa', () => {
  assert.equal(created.status, 200)
  assert.equal(created.json.title, 'A Última Luz')
  assert.ok([5, 10, 15].every((d) => created.json.durations.includes(d)))
  assert.equal(Math.max(...created.json.durations), 15, 'bloco nunca passa de 15 s')
  assert.deepEqual(created.json.lint, [])
  assert.equal(typeof created.json.estimate.suggested, 'number')
  assert.equal(created.json.busy, null)
})

test('ideia: formato, duração e idioma só aceitam valores válidos', async () => {
  const r = await call('PUT', `/projects/${id}/fields`, { idea: { aspect: '4:3', targetSeconds: 99999, language: 'klingon', logline: 'x'.repeat(5000) } })
  assert.equal(r.status, 200)
  const p = (await call('GET', `/projects/${id}`)).json
  assert.notEqual(p.idea.aspect, '4:3')
  assert.ok(p.idea.targetSeconds <= 900)
  assert.notEqual(p.idea.language, 'klingon')
  assert.ok(p.idea.logline.length <= 600)
})

test('criação com ideia filtra campos, aplica limites e mantém os padrões', async () => {
  const idea = { text: 'x'.repeat(8010), tone: 'suspense', language: 'pt-PT', targetSeconds: 1, aspect: '9:16', extra: 'não salvar' }
  const r = await call('POST', '/projects', { title: 'Vertical', idea })
  assert.equal(r.status, 200)
  const expected = { text: 'x'.repeat(8000), tone: 'suspense', language: 'pt-BR', targetSeconds: 10, aspect: '9:16', logline: '', voiceover: false }
  assert.deepEqual(r.json.idea, expected)
  assert.deepEqual(loadProject(r.json.id).idea, expected)
})

test('prévia do orçamento simula outra resolução sem gravar ou aprovar o projeto', async () => {
  const p = (await call('POST', '/projects', {})).json
  const path = '/projects/' + p.id
  const shot = await call('POST', path + '/shots', { duration: 10, prompt: LONG })
  const file = join(dir, 'studio', p.id, 'project.json')
  const before = readFileSync(file, 'utf8')
  const preview = await call('GET', path + '/budget?resolution=1080p')
  assert.equal(preview.status, 200)
  assert.ok(preview.json.videos > shot.json.estimate.videos)
  assert.equal((await call('GET', path + '/budget?resolution=2160p')).status, 400)
  assert.equal(readFileSync(file, 'utf8'), before)
  const approved = await call('POST', path + '/budget', { resolution: '1080p', limit: 10 })
  assert.deepEqual(preview.json, approved.json.estimate)
})

async function completedShot(limit = 5) {
  const p = (await call('POST', '/projects', {})).json
  const shot = (await call('POST', '/projects/' + p.id + '/shots', { duration: 10, prompt: LONG })).json.shots[0]
  patchProject(p.id, (q) => {
    Object.assign(q.budget, { limit, approvedAt: Date.now() })
    Object.assign(q.shots[0], { status: 'done', clip: 'clips/old.mp4', cost: 0.5, jobId: 'old-job' })
    q.spendLog.push({ kind: 'video', usd: 0.5, key: 'shot-' + shot.id + '-old-job' })
  })
  return { projectId: p.id, shotId: shot.id }
}

test('o lote de imagens inclui o custo do quadro inicial solicitado após concluir o vídeo', async () => {
  const { projectId, shotId } = await completedShot()
  const path = '/projects/' + projectId + '/shots/' + shotId
  const result = await call('PUT', path, { frameMode: 'start_image' })
  const { estimate } = result.json
  assert.equal(estimate.missingStarts, 1)
  assert.equal(estimate.images, 0.04)
  assert.equal(estimate.videos, 0)
  const uploaded = await call('POST', path + '/upload-start', { dataUrl: PNG })
  assert.equal(uploaded.json.estimate.missingStarts, 0)
  assert.equal(uploaded.json.estimate.images, 0)
})

test('refazer após recusa local, HTTP 400 ou envio incerto nunca retoma o job anterior', async (t) => {
  let sends = 0
  let duringSend
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/videos/models')) return new Response('', { status: 503 })
    assert.equal(options.method, 'POST')
    assert.ok(url.endsWith('/videos'))
    sends++
    duringSend()
    if (sends === 1) return new Response('recusado', { status: 400 })
    throw new Error('conexão perdida')
  })
  for (const [limit, error, expectedSends, uncertain] of [
    [0.51, /orçamento/, 0, false],
    [5, /OpenRouter 400/, 1, false],
    [5, /conexão caiu/, 2, true],
  ]) {
    const { projectId, shotId } = await completedShot(limit)
    let sending
    duringSend = () => { sending = loadProject(projectId).shots[0] }
    await assert.rejects(genShot(projectId, shotId, { redo: true }), error)
    assert.equal(sends, expectedSends)
    if (expectedSends) {
      assert.equal(sending.status, 'running')
      assert.equal(sending.jobId, undefined, 'uma queda durante o envio não pode retomar o vídeo antigo')
    }
    const p = (await call('GET', '/projects/' + projectId)).json
    const shot = p.shots[0]
    assert.equal(shot.status, 'error')
    assert.equal(shot.jobId, undefined)
    assert.equal(!!shot.uncertain, uncertain)
    assert.equal(shot.jobFailed, !uncertain)
    assert.equal(shot.clip, 'clips/old.mp4')
    assert.equal(shot.cost, 0.5)
    assert.equal(shot.takes[0].jobId, 'old-job')
    assert.equal(p.spent, 0.5)
  }
})

test('refazer não descarta um job já aceito que ainda precisa ser retomado', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('envio inesperado') })
  const { projectId, shotId } = await completedShot()
  patchProject(projectId, (p) => {
    Object.assign(p.shots[0], { status: 'error', jobId: 'new-job', error: 'Tempo esgotado' })
  })
  await assert.rejects(genShot(projectId, shotId, { redo: true }), /Retome a geração pendente/)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(loadProject(projectId).shots[0].jobId, 'new-job')
})

test('bloco novo já nasce na duração do modelo, com os tempos do prompt reescalados', async () => {
  await call('POST', `/projects/${id}/refs`, { code: 'bolt', name: 'Bolt' })
  const r = await call('POST', `/projects/${id}/shots`, { title: 'Abertura', duration: 20, refs: ['BOLT', 'NAOEXISTE'], frameMode: 'start_image', startImage: { prompt: 'Bolt under the lamp' }, prompt: `[[BOLT]] polishes the lamp. Shot 1 [0-10s] ${LONG} Shot 2 [10-20s] ${LONG}` })
  assert.equal(r.status, 200)
  const s = r.json.project?.shots?.[0] ?? (await call('GET', `/projects/${id}`)).json.shots[0]
  assert.equal(s.duration, 15)
  assert.match(s.prompt, /\[0-7\.5s\].*\[7\.5-15s\]/s)
  assert.deepEqual(s.refs, ['BOLT'], 'código inexistente não entra no bloco')
  // mudar a duração reescala os tempos de novo
  await call('PUT', `/projects/${id}/shots/${s.id}`, { duration: 10 })
  const after = (await call('GET', `/projects/${id}`)).json.shots[0]
  assert.equal(after.duration, 10)
  assert.match(after.prompt, /\[0-5s\].*\[5-10s\]/s)
})

test('prévia mostra o prompt que vai de verdade (descrição fixa e estilo incluídos)', async () => {
  await call('PUT', `/projects/${id}/refs/BOLT`, { lock: 'small rusty robot with one round blue eye' })
  await call('PUT', `/projects/${id}/fields`, { style: { look: 'moody 35mm film, sodium street light' } })
  const s = (await call('GET', `/projects/${id}`)).json.shots[0]
  const r = await call('GET', `/projects/${id}/shots/${s.id}/preview`)
  assert.equal(r.status, 200)
  assert.match(r.json.prompt, /small rusty robot with one round blue eye/)
  assert.match(r.json.prompt, /Style: moody 35mm film, sodium street light\./)
  assert.match(r.json.prompt, /Avoid:/)
  assert.deepEqual(r.json.missing, ['BOLT'], 'sem imagem ainda: avisa que a referência não vai junto')
})

test('uploads: só imagem/áudio de verdade, com mensagem clara', async () => {
  const bad = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: 'data:image/heic;base64,AAAA' })
  assert.equal(bad.status, 400)
  assert.match(bad.json.error, /PNG, JPG ou WEBP/)
  const html = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' })
  assert.equal(html.status, 400)
  const music = await call('POST', `/projects/${id}/music`, { dataUrl: PNG })
  assert.equal(music.status, 400)
  assert.match(music.json.error, /MP3/)
  const ok = await call('POST', `/projects/${id}/refs/BOLT/upload`, { dataUrl: PNG })
  assert.equal(ok.status, 200)
  const ref = (await call('GET', `/projects/${id}`)).json.refs[0]
  assert.match(ref.image, /^assets\/BOLT-image-.*\.png$/)
  // mudar a descrição fixa depois da imagem marca a imagem como desatualizada
  await call('PUT', `/projects/${id}/refs/BOLT`, { lock: 'tall chrome robot' })
  const p = (await call('GET', `/projects/${id}`)).json
  assert.equal(p.refs[0].imageOutdated, true)
  assert.ok(p.lint.some((i) => i.code === 'ref-outdated'))
})

test('arquivos: nada fora da pasta do projeto, download com nome do filme', async () => {
  const esc = await call('GET', `/projects/${id}/file?p=${encodeURIComponent('../../.env.local')}`)
  assert.equal(esc.status, 400)
  mkdirSync(join(dir, 'studio', id, 'final'), { recursive: true })
  writeFileSync(join(dir, 'studio', id, 'final', 'legendas.srt'), '1\n00:00:01,000 --> 00:00:02,000\nOi\n')
  const srt = await call('GET', `/projects/${id}/file?p=${encodeURIComponent('final/legendas.srt')}&download=1`)
  assert.equal(srt.status, 200)
  assert.match(srt.headers['content-disposition'], /attachment; filename="A-Ultima-Luz-legendas\.srt"/)
  const p = (await call('GET', `/projects/${id}`)).json
  const img = await call('GET', `/projects/${id}/file?p=${encodeURIComponent(p.refs[0].image)}`)
  assert.equal(img.status, 200)
  assert.equal(img.headers['content-type'], 'image/png')
})

test('orçamento: obrigatório, com teto de segurança, antes de gerar', async () => {
  const run = await call('POST', `/projects/${id}/run`, { task: 'videos' })
  assert.equal(run.status, 400)
  assert.match(run.json.error, /orçamento/i)
  assert.equal((await call('POST', `/projects/${id}/budget`, { limit: 0 })).status, 400)
  assert.equal((await call('POST', `/projects/${id}/budget`, { limit: 500 })).status, 400)
})

test('plano de edição salvo vira por id de bloco e descarta lixo', async () => {
  const s = (await call('GET', `/projects/${id}`)).json.shots[0]
  await call('PUT', `/projects/${id}/fields`, { editPlan: { clips: [{ shot: 1, transition: 'explode' }, { shotId: 'fantasma' }], fade: -3, titleCard: { text: '' } } })
  const p = (await call('GET', `/projects/${id}`)).json
  assert.deepEqual(p.editPlan.clips.map((c) => c.shotId), [s.id])
  assert.equal(p.editPlan.clips[0].transition, 'cut')
  assert.equal(p.editPlan.fade, 0)
  assert.equal(p.editPlan.titleCard, null)
})

test('app fechado no meio: retoma sem pagar de novo e nunca reenvia às cegas', async () => {
  const file = join(dir, 'studio', id, 'project.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const base = raw.shots[0]
  raw.run = { state: 'running', task: 'videos', updatedAt: Date.now() }
  raw.shots = [
    { ...base, id: 'sjob', status: 'running', jobId: 'job-123' }, // já enviado: retoma o mesmo job
    { ...base, id: 'snojob', status: 'running', jobId: undefined }, // caiu durante o envio: pode ter cobrado
  ]
  writeFileSync(file, JSON.stringify(raw))
  const p = (await call('GET', `/projects/${id}`)).json
  assert.equal(p.run.state, 'paused')
  assert.equal(p.shots[0].status, 'todo')
  assert.equal(p.shots[0].jobId, 'job-123')
  assert.equal(p.shots[1].status, 'error')
  assert.equal(p.shots[1].uncertain, true)
  assert.match(p.shots[1].error, /openrouter\.ai\/activity/)
})

test('exclusão move a pasta inteira, tenta de novo e conclui uma limpeza pendente', async (t) => {
  const {dirOf, listProjects, STUDIO} = await import('../tools/studio/project.mjs')
  const {default: fs} = await import('node:fs')
  const {default: promises} = await import('node:fs/promises')
  const {syncBuiltinESMExports} = await import('node:module')
  const {setTimeout: delay} = await import('node:timers/promises')
  const keep = (await call('POST','/projects',{title:'Preservar'})).json
  const project = (await call('POST','/projects',{title:'Excluir'})).json
  const folder = dirOf(project.id)
  const clip = join(folder,'clips','preview.mp4')
  writeFileSync(clip,'conteúdo de teste')
  const rename = fs.renameSync
  const remove = promises.rm
  let attempts = 0, locked = true, cleanup
  t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports()})
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===folder && ++attempts===1)throw Object.assign(new Error('bloqueado'),{code:'EBUSY'})
    return rename(from,to)
  })
  t.mock.method(promises,'rm',async(path,options)=>{
    if(locked && path.startsWith(join(STUDIO,'.vm-delete-'+project.id+'-'))){
      cleanup=path
      assert.ok(options.maxRetries>0)
      throw Object.assign(new Error('ocupado'),{code:'ENOTEMPTY'})
    }
    return remove(path,options)
  })
  syncBuiltinESMExports()
  const deleted = await call('DELETE','/projects/'+project.id)
  assert.equal(attempts,2)
  assert.deepEqual(deleted.json,{ok:true,cleanupPending:true})
  assert.equal(fs.existsSync(folder),false)
  assert.equal(readFileSync(join(cleanup,'clips','preview.mp4'),'utf8'),'conteúdo de teste')
  assert.ok(!listProjects().some(p=>p.id===project.id))
  await delay(10)
  locked=false
  listProjects()
  for(let i=0;i<100 && fs.existsSync(cleanup);i++)await delay(20)
  assert.equal(fs.existsSync(cleanup),false)
  assert.equal(loadProject(keep.id).title,'Preservar')
  assert.equal((await call('DELETE','/projects/'+project.id)).status,200)
  assert.equal((await call('DELETE','/projects/'+keep.id)).json.cleanupPending,false)
})

test('um bloqueio permanente do Windows mantém o projeto completo e não expõe o caminho',async t=>{
  const {dirOf} = await import('../tools/studio/project.mjs')
  const {default: fs} = await import('node:fs')
  const {syncBuiltinESMExports} = await import('node:module')
  const {id}=(await call('POST','/projects',{title:'Em uso'})).json
  const folder=dirOf(id)
  const asset=join(folder,'assets','imagem.png')
  writeFileSync(asset,'original')
  const rename=fs.renameSync
  t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports()})
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===folder)throw Object.assign(new Error(folder),{code:'EPERM'})
    return rename(from,to)
  })
  syncBuiltinESMExports()
  const result=await call('DELETE','/projects/'+id)
  assert.match(result.json.error,/Feche os arquivos/)
  assert.ok(!result.json.error.includes(folder))
  assert.equal(readFileSync(asset,'utf8'),'original')
  assert.equal(loadProject(id).title,'Em uso')
})

test('cancelar uma prévia pausada libera o arquivo para exclusão no Windows', async () => {
  const { once } = await import('node:events')
  const { PassThrough } = await import('node:stream')
  const { sendFile } = await import('../tools/lib/http.mjs')
  const file = join(dir, 'preview.mp4')
  writeFileSync(file, Buffer.alloc(256 * 1024))
  const res = new PassThrough({ highWaterMark: 1 })
  res.setHeader = () => {}
  const pipe = once(res, 'pipe')
  sendFile({method:'GET',headers:{range:'bytes=10-'}},res,file)
  const [stream] = await pipe
  await once(res, 'readable')
  assert.ok(stream.isPaused())
  const closed = once(stream,'close',{signal:AbortSignal.timeout(3000)})
  res.destroy()
  await closed
  assert.equal(stream.closed,true)
})
