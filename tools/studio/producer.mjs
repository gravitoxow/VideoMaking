// Produção completa: leva o projeto da ideia ao filme pronto, uma etapa por vez, dentro do orçamento aprovado.
// Cada etapa diz sozinha se já está feita, então parar, fechar o app ou mexer à mão e clicar em Continuar retoma
// do ponto certo sem repetir (nem pagar de novo) o que já existe.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { directorAction, hashText, outputs, currentSpec } from './actions.mjs'
import { dialogueLines, lintShots } from './continuity.mjs'
import { probe } from './edit.mjs'
import { dirOf, loadProject, patchProject, safePath, saveAsset } from './project.mjs'
import { assertBudget, produceMedia, runAuto, step } from './runner.mjs'
import { getSettings } from './settings.mjs'
import { VOICES, composeMusic, langName, musicPrompt, sampleText, speak, voiceId } from './sound.mjs'
import { findModel } from './videoModels.mjs'

const has = (id, rel) => !!rel && existsSync(join(dirOf(id), rel))
const codesOf = (p) => p.refs.map((r) => r.code)
const speakersOf = (p) => new Set(p.shots.flatMap((s) => (s.audio ? dialogueLines(s.dialogue, codesOf(p), s.speaker).map((l) => l.code) : [])).filter(Boolean))
const narrated = (p) => p.shots.filter((s) => s.narration?.trim())
const spokenNarration = (s) => s.narrationAudio?.text === s.narration?.trim()
const needsVoice = (p) => {
  const spec = currentSpec()
  return (spec?.refAudios ?? 0) > 0 ? p.refs.filter((r) => speakersOf(p).has(r.code) && !r.voiceSample) : []
}

// ---------------- som ----------------

/** Amostra de voz do personagem: vira referência de áudio em todo plano em que ele fala. */
export async function genVoiceSample(id, code) {
  const p = loadProject(id)
  const r = p.refs.find((x) => x.code === code)
  if (!r) throw new Error(`Referência ${code} não existe.`)
  const settings = getSettings()
  assertBudget(p, settings.voiceCostUsd)
  const taken = p.refs.filter((x) => x.code !== code && x.voiceSample).map((x) => x.voiceName)
  const voice = voiceId(r.voiceName, VOICES.find((v) => !taken.includes(v.id))?.id)
  const lang = langName(p.idea.language)
  const out = await speak({
    projectId: id, text: sampleText(p.idea.language), voice, settings, label: `Voz de ${r.name}`, stage: 'voice',
    instructions: `Speak naturally${lang ? ` in ${lang}` : ''}, like a film actor, not a narrator. ${r.voice || ''}`.trim(),
  })
  const rel = saveAsset(id, 'assets', `${code}-voz-${Date.now().toString(36)}.${out.ext}`, out.buffer)
  patchProject(id, (q) => {
    const x = q.refs.find((y) => y.code === code)
    if (x) Object.assign(x, { voiceSample: rel, voiceName: voice })
  })
}

/** Narração dos planos que têm texto (só os que faltam ou mudaram; force regrava). */
export async function genNarration(id, { shotId, force = false } = {}) {
  const list = narrated(loadProject(id)).filter((s) => (!shotId || s.id === shotId) && (force || !spokenNarration(s)))
  for (const { id: sid } of list) {
    const p = loadProject(id)
    const s = p.shots.find((x) => x.id === sid)
    const settings = getSettings()
    assertBudget(p, settings.voiceCostUsd)
    const text = s.narration.trim()
    const lang = langName(p.idea.language)
    const out = await speak({
      projectId: id, text, voice: voiceId(p.sound.narratorVoice || settings.narratorVoice), settings, label: `Narração: ${s.title}`,
      instructions: `Film narrator${lang ? ` speaking ${lang}` : ''}. ${p.sound.narratorStyle || `Intimate, restrained, unhurried. Tone: ${p.idea.tone || 'cinematic'}.`}`,
    })
    const rel = saveAsset(id, 'assets', `narracao-${sid}-${Date.now().toString(36)}.${out.ext}`, out.buffer)
    const seconds = (await probe(safePath(id, rel))).duration
    patchProject(id, (q) => {
      const x = q.shots.find((y) => y.id === sid)
      if (x) x.narrationAudio = { file: rel, text, seconds }
    })
  }
}

export async function genMusic(id) {
  const p = loadProject(id)
  const settings = getSettings()
  assertBudget(p, settings.musicCostUsd)
  const seconds = p.shots.reduce((a, s) => a + (s.clipDuration ?? s.duration), 0) || p.idea.targetSeconds
  const out = await composeMusic({ projectId: id, prompt: musicPrompt(p, seconds), settings })
  const rel = saveAsset(id, 'assets', `trilha-${Date.now().toString(36)}.${out.ext}`, out.buffer)
  patchProject(id, (q) => (q.outputs.music = rel))
}

// ---------------- etapas ----------------

/** Uma etapa que melhora o filme mas não é essencial: falhou, anota e segue (o que já foi pago está guardado). */
const optional = (fn) => async (id, st) => {
  try {
    await fn(id, st)
  } catch (e) {
    if (st.pause) throw e // você pausou: não é falha, a etapa continua pendente
    const key = st.current
    patchProject(id, (p) => (p.production = { ...p.production, skipped: { ...p.production?.skipped, [key]: e.message } }))
  }
}
const skipped = (p, key) => !!p.production?.skipped?.[key]
const approve = (id, ...keys) => patchProject(id, (p) => keys.forEach((k) => (p.approved[k] = true)))
const grave = (p) => lintShots(p, currentSpec(), (x) => (x.videoModel ? findModel(x.videoModel) : currentSpec())).some((x) => x.severity === 'alta')

async function planShots(id, st) {
  for (let i = 0; i < 40; i++) {
    const p = loadProject(id)
    if (p.shots.length && !p.continuation) return
    step(id, st, p.shots.length ? `Planejando os planos (${p.shots.length} prontos)` : 'Planejando os planos')
    await directorAction(id, 'shots', {})
  }
  throw new Error('O Diretor não concluiu a lista de planos. Os planos prontos foram guardados.')
}

const STEPS = [
  { key: 'story', label: 'História', busy: 'Montando a estrutura da história', done: (p) => !!p.idea.premise && !!p.story?.want, run: (id) => directorAction(id, 'develop') },
  { key: 'script', label: 'Roteiro', busy: 'Escrevendo o roteiro', done: (p) => !!p.script.trim(), run: (id) => directorAction(id, 'script') },
  {
    key: 'review', label: 'Revisão do roteiro', busy: 'Revisando o roteiro',
    // um roteiro que você aprovou nem é revisado; um que você escreveu recebe a nota, mas não é reescrito
    done: (p) => p.approved.script || !!p.production?.reviewed,
    run: async (id, st) => {
      await directorAction(id, 'scriptReview')
      const p = loadProject(id)
      if (p.scriptScore?.weak && p.scriptScore.mustFix.length && !p.scriptManual) {
        step(id, st, `Reescrevendo o roteiro (nota ${p.scriptScore.average})`)
        await directorAction(id, 'script', { feedback: `O roteiro atual recebeu nota ${p.scriptScore.average}. Mantenha o que funciona e corrija:\n- ${p.scriptScore.mustFix.join('\n- ')}` })
        step(id, st, 'Conferindo a nova versão')
        await directorAction(id, 'scriptReview')
      }
      patchProject(id, (q) => {
        q.production = { ...q.production, reviewed: hashText(q.script) }
        q.approved.idea = q.approved.script = true
      })
    },
  },
  { key: 'bible', label: 'Personagens e cenários', busy: 'Criando personagens e cenários', done: (p) => p.refs.length > 0, run: async (id) => (await directorAction(id, 'bible'), approve(id, 'bible')) },
  { key: 'shots', label: 'Planos', busy: 'Planejando os planos', done: (p) => p.shots.length > 0 && !p.continuation, run: planShots },
  {
    key: 'check', label: 'Continuidade', busy: 'Conferindo a continuidade',
    done: (p) => !!p.approved.shots || !!p.production?.checked || p.shots.some((s) => s.clip),
    run: async (id, st) => {
      await optional((x) => directorAction(x, 'shotsReview'))(id, st)
      const p = loadProject(id)
      if (grave(p) || p.reviewNotes?.issues?.some((x) => x.severity !== 'baixa')) {
        step(id, st, 'Corrigindo os planos')
        await optional((x) => directorAction(x, 'resolve'))(id, st)
      }
      patchProject(id, (q) => (q.production = { ...q.production, checked: true, plansReady: true }))
      if (grave(loadProject(id))) return { state: 'review', detail: 'Alguns planos têm um problema grave de continuidade. Corrija na etapa Planos e clique em Continuar.' }
    },
  },
  { key: 'images', label: 'Imagens', busy: 'Gerando imagens', done: (p) => p.shots.length > 0 && p.refs.every((r) => r.image) && p.shots.every((s) => s.clip || s.frameMode !== 'start_image' || s.startFrame), run: async (id, st) => (await produceMedia(id, st, 'images'), approve(id, 'images')) },
  {
    key: 'voices', label: 'Vozes', busy: 'Criando as vozes', done: (p) => skipped(p, 'voices') || (p.shots.length > 0 && !needsVoice(p).length) || (p.shots.length > 0 && p.shots.every((s) => s.clip)),
    run: optional(async (id, st) => {
      for (const r of needsVoice(loadProject(id))) {
        step(id, st, `Criando a voz de ${r.name}`)
        await genVoiceSample(id, r.code)
      }
    }),
    // os vídeos são a parte cara: sem a voz fixa, quem decide se segue assim é a pessoa
    after: (p) => p.production.skipped?.voices && `Não consegui criar as vozes: ${p.production.skipped.voices} Envie uma amostra na Bíblia, tente de novo ou clique em Continuar para o modelo escolher as vozes.`,
  },
  {
    key: 'videos', label: 'Vídeos', busy: 'Gerando vídeos', done: (p) => p.shots.length > 0 && p.shots.every((s) => s.status === 'done'),
    run: async (id, st) => {
      const end = await produceMedia(id, st, 'videos')
      if (end.state === 'review') return end
      approve(id, 'videos')
    },
  },
  { key: 'narration', label: 'Narração', busy: 'Gravando a narração', done: (p) => skipped(p, 'narration') || (p.shots.length > 0 && narrated(p).every(spokenNarration)), run: optional((id) => genNarration(id)) },
  { key: 'plan', label: 'Plano de montagem', busy: 'Decidindo a montagem', done: (p) => !!p.editPlan, run: (id) => directorAction(id, 'editPlan') },
  { key: 'music', label: 'Trilha', busy: 'Compondo a trilha', done: (p) => p.production?.music === false || skipped(p, 'music') || has(p.id, p.outputs.music), run: optional(async (id) => (await genMusic(id), approve(id, 'sound'))) },
  {
    key: 'film', label: 'Filme', busy: 'Montando o filme',
    done: (p) => has(p.id, p.outputs.film?.file) && p.shots.every((s) => (s.clipAt ?? 0) <= p.outputs.film.at),
    run: async (id) => (await outputs(id, 'film'), approve(id, 'edit')),
  },
  {
    key: 'publish', label: 'Título, capa e trailer', busy: 'Preparando a publicação', done: (p) => skipped(p, 'publish') || (has(p.id, p.outputs.trailer?.file) && has(p.id, p.outputs.thumb?.file)),
    run: optional(async (id, st) => {
      if (!loadProject(id).publish.youtubeTitle) await directorAction(id, 'publish')
      await outputs(id, 'youtube')
      const p = loadProject(id)
      if (!has(id, p.outputs.thumb?.file)) {
        step(id, st, 'Fazendo a capa')
        const rel = coverFrame(p)
        if (rel) {
          await outputs(id, 'thumb-frame', { rel })
          await outputs(id, 'thumb-title', { text: p.publish.thumbText })
        }
      }
      step(id, st, 'Montando o trailer')
      await outputs(id, 'trailer')
    }),
  },
]

/** Quadro para a capa: um plano fechado com personagem; na falta, qualquer quadro pronto. */
function coverFrame(p) {
  const chars = new Set(p.refs.filter((r) => r.kind === 'character').map((r) => r.code))
  const rank = (s) => (s.refs.some((c) => chars.has(c)) ? 2 : 0) + (['close', 'medium'].includes(s.size) ? 1 : 0)
  const best = p.shots.slice(0, -1).filter((s) => s.startFrame || s.lastFrame).sort((a, b) => rank(b) - rank(a))[0] ?? p.shots.find((s) => s.lastFrame)
  return best && (best.startFrame || best.lastFrame)
}

/** Etapas para a tela: { key, label, state: 'done' | 'now' | 'todo' | 'skipped', note }. */
export function productionSteps(p) {
  if (!p.production) return []
  let first = true
  return STEPS.map((s) => {
    const note = p.production.skipped?.[s.key] ?? ''
    if (note) return { key: s.key, label: s.label, state: 'skipped', note }
    const done = !!s.done(p)
    const state = done ? 'done' : first ? 'now' : 'todo'
    if (!done) first = false
    return { key: s.key, label: s.label, state, note }
  })
}

/** Estimativa do curta inteiro. Antes de existir bíblia e planos, supõe 4 referências e um quadro a cada 2 planos. */
export function productionEstimate(p, videos, images, s) {
  const plans = p.shots.length || Math.ceil(p.idea.targetSeconds / 7)
  const guess = (p.refs.length ? 0 : 4 * s.imageCostUsd) + (p.shots.length ? 0 : Math.ceil(plans / 2) * (s.frameProvider && s.frameModel ? s.frameCostUsd : s.imageCostUsd))
  const text = (p.script ? 0.05 : 0.15) + (p.shots.length ? 0.05 : 0.04 * plans) + (p.shots.every((x) => x.clip) && p.shots.length ? 0 : 0.004 * plans)
  const sound = (p.outputs.music ? 0 : s.musicCostUsd) + (p.idea.language === 'none' ? 0 : 2 * s.voiceCostUsd) + (p.idea.voiceover ? Math.ceil(plans / 2) * s.voiceCostUsd : 0)
  const parts = { videos, images: images + guess, text, sound }
  const total = Object.values(parts).reduce((a, x) => a + x, 0)
  return { ...parts, total, suggested: Math.max(1, Math.ceil(total * 1.2 * 2) / 2) }
}

/** Começa ou continua a produção completa. stopAtPlans: para antes de gastar com imagens e vídeos. */
export function produce(id, body = {}) {
  const p0 = loadProject(id)
  if (!p0.idea.text.trim() && !p0.idea.premise && !p0.script.trim()) throw new Error('Escreva a ideia do curta antes de produzir.')
  if (p0.pendingPlan) throw new Error('Revise o lote de planos salvo antes de produzir.')
  // confere antes de mexer no projeto: sem orçamento nada muda
  if (p0.budget.approvedAt && p0.budget.limit > 0)
    patchProject(id, (p) => {
      const before = p.production ?? { startedAt: Date.now(), stopAtPlans: true, music: true }
      p.production = {
        ...before,
        ...(typeof body.stopAtPlans === 'boolean' ? { stopAtPlans: body.stopAtPlans } : {}),
        ...(typeof body.music === 'boolean' ? { music: body.music } : {}),
        // clicar em Continuar tenta de novo o que foi pulado por erro só quando você pede
        ...(body.retrySkipped ? { skipped: {} } : {}),
        // parou para você ver os planos e você clicou em Continuar: planos aceitos
        ...(before.plansReady && before.waiting ? { plansOk: true, waiting: false } : {}),
      }
    })
  runAuto(id, 'full', 'Produzindo o curta', async (st) => {
    for (const s of STEPS) {
      if (s.done(loadProject(id))) continue
      const p = loadProject(id)
      if (s.key === 'images' && p.production.stopAtPlans && !p.production.plansOk) {
        patchProject(id, (q) => (q.production = { ...q.production, plansReady: true, waiting: true }))
        return { state: 'review', detail: `História e ${p.shots.length} planos prontos. Leia, mude o que quiser e clique em Continuar para gerar imagens e vídeos.` }
      }
      if (s.key === 'images' && grave(p)) return { state: 'review', detail: 'Alguns planos têm um problema grave de continuidade. Corrija na etapa Planos e clique em Continuar.' }
      if (s.key === 'images') approve(id, 'shots')
      st.current = s.key
      step(id, st, s.busy)
      const end = await s.run(id, st)
      if (end?.state === 'review') return end
      const stop = s.after?.(loadProject(id))
      if (stop) return { state: 'review', detail: stop }
    }
    approve(id, 'edit', 'publish')
    patchProject(id, (p) => (p.production = { ...p.production, finishedAt: Date.now() }))
    const missed = Object.keys(loadProject(id).production.skipped ?? {})
    return { state: 'done', detail: missed.length ? `Curta pronto. Ficou sem: ${STEPS.filter((s) => missed.includes(s.key)).map((s) => s.label.toLowerCase()).join(', ')}.` : 'Curta pronto.' }
  })
}

/** Sai do modo de produção completa. Nada do que foi feito é apagado. */
export function cancelProduction(id) {
  patchProject(id, (p) => {
    delete p.production
    if (p.run.task === 'full') p.run = { state: 'idle', detail: '', updatedAt: Date.now() }
  })
}
