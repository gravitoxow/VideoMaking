// Armazenamento dos projetos do Estúdio: studio/<id>/project.json (+ assets, frames, clips, final).
// Tudo é síncrono de propósito: só existe um processo (o servidor local), então não há corrida.
import { APP_ROOT, STUDIO_DIR } from '../lib/paths.mjs'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, lstatSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { join, resolve, sep } from 'node:path'

export const ROOT = APP_ROOT
export const STUDIO = STUDIO_DIR

export const STAGES = ['idea', 'script', 'bible', 'shots', 'images', 'videos', 'sound', 'edit', 'publish']

export function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function dirOf(id) {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error('id de projeto inválido')
  return join(STUDIO, id)
}

/** Resolve um caminho relativo dentro da pasta do projeto, sem deixar sair dela. */
export function safePath(id, rel) {
  const base = dirOf(id)
  const full = resolve(base, rel)
  if (full !== base && !full.startsWith(base + sep)) throw new Error('caminho inválido')
  return full
}

export function defaultProject(init = {}) {
  return {
    id: newId(),
    title: init.title || 'Novo curta',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    idea: { text: '', aspect: '16:9', targetSeconds: 60, tone: '', language: 'pt-BR', logline: '', voiceover: false },
    story: null,
    script: '',
    sound: { narratorVoice: '', narratorStyle: '', musicPrompt: '' },
    style: { look: '', negative: '' },
    refs: [],
    shots: [],
    approved: {},
    budget: { limit: 0, approvedAt: null, resolution: '480p', audio: true, reviewFirst: true, reviewEach: false, supervisor: true, autoRedo: false },
    spendLog: [],
    run: { state: 'idle', detail: '', updatedAt: Date.now() },
    publish: { youtubeTitle: '', description: '', tags: [], hashtags: '', thumbPrompt: '', thumbText: '', thumbRefs: [], trailerPlan: [], pinnedComment: '' },
    stale: {},
    outputs: {},
    reviewNotes: [],
    ...init,
  }
}

function readProject(dir) {
  const file=join(dir,'project.json')
  try { return JSON.parse(readFileSync(file,'utf8')) }
  catch(error) {
    const backup=join(dir,'project.previous.json')
    if(!existsSync(backup)) throw error
    const p=JSON.parse(readFileSync(backup,'utf8'))
    // Um envio pode ter acontecido após o último ponto salvo.
    p.recovered=true
    p.budget.approvedAt=null
    p.planningLimit=0
    return p
  }
}

export function listProjects() {
  if (!existsSync(STUDIO)) return []
  const out = []
  for (const d of readdirSync(STUDIO, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    if (tombstone.test(d.name)) { void purge(d.name); continue }
    try {
      const p = readProject(join(STUDIO,d.name))
      out.push({
        id: p.id,
        title: p.title,
        updatedAt: p.updatedAt,
        aspect: p.idea?.aspect,
        seconds: p.idea?.targetSeconds,
        cover: p.outputs?.thumb?.file || p.shots.find(s=>s.startFrame)?.startFrame || p.shots.find(s=>s.lastFrame)?.lastFrame || p.refs?.find(r=>r.kind==='location' && r.image)?.image || p.refs?.find(r=>r.image)?.image,
        finished: !!p.outputs?.film,
        exports: ['film','trailer'].flatMap(kind=>{
          const media=p.outputs?.[kind]
          if(!media?.file)return []
          return [{kind,file:media.file,at:media.at,duration:media.duration,resolution:media.resolution}]
        }),
        shots: p.shots.length,
        done: p.shots.filter((s) => s.status === 'done').length,
        spent: spent(p),
        runState: p.run?.state,
      })
    } catch {
      /* ignora pastas estranhas */
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}

export function loadProject(id) {
  const file = join(dirOf(id), 'project.json')
  if (!existsSync(file) && !existsSync(join(dirOf(id),'project.previous.json'))) throw new Error('projeto não encontrado')
  const p = readProject(dirOf(id))
  if(p.id!==id)throw new Error('Identificador de projeto inconsistente.')
  return { ...defaultProject(), ...p }
}

export function saveProject(p) {
  p.updatedAt = Date.now()
  const dir = dirOf(p.id)
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, 'project.json.tmp')
  writeFileSync(tmp, JSON.stringify(p, null, 1))
  const current=join(dir,'project.json')
  if(existsSync(current)){
    try {
      JSON.parse(readFileSync(current,'utf8'))
      copyFileSync(current,join(dir,'project.previous.tmp'))
      renameSync(join(dir,'project.previous.tmp'),join(dir,'project.previous.json'))
    } catch(error) { if(!(error instanceof SyntaxError)) throw error }
  }
  renameSync(tmp,current)
  return p
}

export function createProject(init) {
  const p = defaultProject(init)
  for (const d of ['assets', 'frames', 'clips', 'final']) mkdirSync(join(dirOf(p.id), d), { recursive: true })
  return saveProject(p)
}

// Mova o projeto inteiro antes de remover arquivos. O Windows pode manter uma
// prévia aberta por alguns instantes, mesmo depois de sair da tela de edição.
const pendingDeletes = new Set()
const tombstone = /^\.vm-delete-[a-z0-9]+-[a-f0-9]{32}$/

async function purge(name) {
  if (!tombstone.test(name) || pendingDeletes.has(name)) return false
  const root = resolve(STUDIO)
  const path = resolve(root, name)
  if (!path.startsWith(root + sep)) throw new Error('Destino de exclusão inválido.')
  pendingDeletes.add(name)
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
    return true
  } catch {
    // A biblioteca tenta novamente ao reabrir, inclusive após reiniciar o app.
    return false
  } finally {
    pendingDeletes.delete(name)
  }
}

export async function deleteProject(id, checkIdle) {
  const source = dirOf(id)
  const name = '.vm-delete-' + id + '-' + randomUUID().replaceAll('-', '')
  for (let attempt = 0; ; attempt++) {
    checkIdle()
    if (!existsSync(source)) return { ok: true }
    try {
      if (!lstatSync(source).isDirectory()) throw new Error('Pasta de projeto inválida.')
      renameSync(source, join(STUDIO, name))
      break
    } catch (err) {
      if (attempt >= 5 || !['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(err.code))
        throw new Error('Não foi possível excluir o projeto. Feche os arquivos abertos em outros programas e tente novamente.')
      await delay(100 * (attempt + 1))
    }
  }
  const removed = await purge(name)
  return { ok: true, cleanupPending: !removed }
}

/** Lê, altera e grava de uma vez (síncrono, sem corrida). */
export function patchProject(id, fn) {
  const p = loadProject(id)
  const r = fn(p)
  saveProject(p)
  return r === undefined ? p : r
}

export const spent = (p) => Math.round(p.spendLog.reduce((a, e) => a + (e.usd ?? 0), 0) * 1e8) / 1e8

export function addSpend(p, kind, usd, what, extra = {}) {
  p.spendLog.push({ at: Date.now(), kind, usd: usd ?? 0, what, ...extra })
}

/** Ajusta o valor de um gasto já registrado (estimativa -> custo real). */
export function fixSpend(p, key, usd) {
  const e = p.spendLog.find((x) => x.key === key)
  if (e && usd != null) Object.assign(e,{usd,estimated:false})
}

export function remaining(p) {
  return Math.round((p.budget.limit - spent(p)) * 1e8) / 1e8
}

export function setRun(p, state, detail = '', task = p.run?.task) {
  p.run = { state, detail, task, updatedAt: Date.now() }
}

export function saveAsset(id, folder, name, buffer) {
  const dir = join(dirOf(id), folder)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, name)
  writeFileSync(file, buffer)
  return `${folder}/${name}`
}

export function copyInto(id, folder, name, src) {
  const dir = join(dirOf(id), folder)
  mkdirSync(dir, { recursive: true })
  copyFileSync(src, join(dir, name))
  return `${folder}/${name}`
}
