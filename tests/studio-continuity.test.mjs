// Regras de continuidade do Estúdio (0.5.0): tudo determinístico, sem IA e sem custo.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allowedDurations,
  buildSrt,
  buildVideoPrompt,
  continuityCuts,
  fileSlug,
  lintShots,
  normalizeEditPlan,
  rescaleTimings,
  snapDuration,
  timings,
  wrapCaption,
} from '../tools/studio/continuity.mjs'

const HAPPYWAN = { name: 'HappyWan', durations: { list: [5, 10, 15, 30, 45] }, refImages: 50, frames: ['first_frame', 'last_frame'], aspects: ['16:9', '9:16'], audio: true }
const LONG = 'Medium shot, slow push in, warm practical light from the lamp, dust floating in the air, quiet street at night, the robot moves carefully and looks up.'

function shot(id, over = {}) {
  return { id, title: id, scene: 'Rua à noite', duration: 10, refs: ['T'], frameMode: 'start_image', startImage: { prompt: 'Wide of the street' }, prompt: `[[T]] polishes the lamp. Shot 1 [0-5s] ${LONG} Shot 2 [5-10s] ${LONG}`, audio: false, dialogue: '', status: 'todo', ...over }
}
const project = (shots, over = {}) => ({ idea: { aspect: '16:9', targetSeconds: 30 }, refs: [{ code: 'T', name: 'Tiago', kind: 'character', lock: '19yo, red jacket' }], shots, ...over })

test('reescala os tempos do prompt quando a duração muda', () => {
  assert.equal(rescaleTimings('A [0-6s] B [6-12s]', 12, 15), 'A [0-7.5s] B [7.5-15s]')
  assert.equal(rescaleTimings('A [0–4 s] B', 8, 10), 'A [0-5s] B')
  assert.equal(rescaleTimings('sem tempos', 8, 10), 'sem tempos')
  assert.equal(rescaleTimings('A [0-4s]', 8, 8), 'A [0-4s]')
  assert.deepEqual(timings('x [0-2,5s] y [2.5-5s]'), [{ a: 0, b: 2.5 }, { a: 2.5, b: 5 }])
})

test('ajusta a duração à que o modelo aceita (até 15 s por bloco)', () => {
  assert.equal(snapDuration(HAPPYWAN, 8), 10)
  assert.equal(snapDuration(HAPPYWAN, 12), 10)
  assert.equal(snapDuration(HAPPYWAN, 13), 15)
  assert.equal(snapDuration(HAPPYWAN, 7.5), 10) // empate entre 5 e 10 fica com o maior
  assert.equal(snapDuration(HAPPYWAN, 40), 15) // bloco nunca passa de 15 s se houver opção menor
  assert.equal(snapDuration({ durations: { min: 4, max: 8 } }, 12), 8)
  assert.equal(snapDuration(null, 99), 15)
  assert.equal(snapDuration(null, 'x'), 10)
  assert.deepEqual(allowedDurations(HAPPYWAN), [5, 10, 15])
  assert.deepEqual(allowedDurations({ durations: { min: 4, max: 6 } }), [4, 5, 6])
})

test('prompt final: imagens numeradas, descrição fixa, estilo e Avoid garantidos', () => {
  const all = [
    { code: 'T', name: 'Tiago', lock: '19yo, red jacket' },
    { code: 'CASA', name: 'Casa', lock: 'blue wooden house' },
  ]
  const out = buildVideoPrompt({ prompt: 'Wide shot.\n[[T]] walks to [[CASA]] at dusk.' }, { sent: [all[0]], all, style: { look: '35mm film, teal shadows' }, hasFirst: true })
  const lines = out.split('\n')
  assert.equal(lines[0], 'Continue from the first frame.')
  assert.match(out, /Image 1 is Tiago: 19yo, red jacket\./)
  assert.match(out, /Casa: blue wooden house\./, 'ref citada sem imagem ainda leva a descrição fixa')
  assert.match(out, /Image 1 walks to Casa at dusk\./)
  assert.match(out, /Style: 35mm film, teal shadows\./)
  assert.match(out, /^Avoid: /m)
  // não duplica o que o Diretor já escreveu
  const again = buildVideoPrompt({ prompt: 'Continue from the first frame. [[T]], 19yo, red jacket, runs. Style: 35mm film, teal shadows. Avoid: text.' }, { sent: [all[0]], all, style: { look: '35mm film, teal shadows', negative: 'blur' }, hasFirst: true })
  assert.equal(again.match(/Continue from the first frame/g).length, 1)
  assert.doesNotMatch(again, /Image 1 is Tiago/)
  assert.equal(again.match(/Style:/g).length, 1)
  assert.equal(again.match(/Avoid:/gi).length, 1)
})

test('checagem automática: aponta os erros de continuidade antes de gastar', () => {
  const p = project([
    shot('a', { frameMode: 'prev_last' }),
    shot('b', { frameMode: 'prev_last', scene: 'Casa de dia' }),
    shot('c', { prompt: 'curto [[X]]', refs: ['T', 'Y'], duration: 12, dialogue: 'Oi', audio: false }),
  ])
  const issues = lintShots(p, HAPPYWAN)
  const codes = issues.map((i) => `${i.shot}:${i.code}`)
  for (const want of ['1:first-prev', '2:cut-prev', '3:code-unknown', '3:ref-missing', '3:duration', '3:short-prompt', '3:mute-dialogue']) assert.ok(codes.includes(want), `faltou ${want} em ${codes}`)
  assert.equal(issues[0].severity, 'alta', 'os graves vêm primeiro')
  // um projeto limpo não reclama de nada
  assert.deepEqual(lintShots(project([shot('a'), shot('b', { frameMode: 'prev_last' }), shot('c', { frameMode: 'prev_last' })]), HAPPYWAN), [])
})

test('checagem: cadeia longa, texto na cena, citação sem imagem e modelo incompatível', () => {
  const chain = [shot('a'), ...['b', 'c', 'd', 'e'].map((id) => shot(id, { frameMode: 'prev_last' }))]
  chain[2].prompt += ' A neon sign reads OPEN.'
  chain[3].prompt += ' [[T]] and [[CASA]].'
  const p = project(chain, { refs: [...project([]).refs, { code: 'CASA', name: 'Casa', kind: 'place', lock: 'blue house' }] })
  const codes = lintShots(p, { ...HAPPYWAN, name: 'Velho', frames: [], aspects: ['9:16'] }).map((i) => `${i.shot}:${i.code}`)
  for (const want of ['5:long-chain', '3:text', '4:code-not-sent', '0:model-frames', '0:model-aspect']) assert.ok(codes.includes(want), `faltou ${want} em ${codes}`)
})

test('plano de edição segue o bloco pelo id, não pela posição', () => {
  const shots = [shot('a'), shot('b', { frameMode: 'prev_last' }), shot('c')]
  // plano antigo (por número) + um bloco duplicado + transição inválida
  const { plan, added } = normalizeEditPlan({ clips: [{ shot: 1, transition: 'dissolve' }, { shot: 2, transition: 'fade' }, { shot: 1 }], fade: 9, music: { volume: 3 } }, shots)
  assert.deepEqual(plan.clips.map((c) => c.shotId), ['a', 'b', 'c'])
  assert.equal(added, 1)
  assert.equal(plan.clips[1].transition, 'cut', 'continuação direta é sempre corte seco')
  assert.equal(plan.fade, 2)
  assert.equal(plan.music.volume, 1)
  // reordenar os blocos não troca um clipe por outro
  const again = normalizeEditPlan(plan, [shots[2], shots[0], shots[1]])
  assert.deepEqual(again.plan.clips.map((c) => c.shotId), ['a', 'b', 'c'])
  assert.equal(again.added, 0)
  // bloco apagado sai do plano
  assert.deepEqual(normalizeEditPlan(plan, [shots[0], shots[2]]).plan.clips.map((c) => c.shotId), ['a', 'c'])
})

test('emenda contínua corta no quadro exato que virou o primeiro quadro do próximo', () => {
  const shots = [shot('a', { lastFrameAt: 9.958 }), shot('b', { frameMode: 'prev_last', lastFrameAt: 9.9 }), shot('c', { frameMode: 'prev_last', stale: true })]
  const clips = shots.map((s) => ({ shotId: s.id, from: 0, to: null, transition: 'fade' }))
  const out = continuityCuts(clips, shots)
  assert.equal(out[0].to, 10)
  assert.equal(out[1].from, 0.042)
  assert.equal(out[1].transition, 'cut')
  assert.equal(out[1].seam, true)
  assert.equal(out[2].seam, undefined, 'bloco desatualizado não ganha emenda')
  // corte manual do usuário vence
  const manual = continuityCuts([{ ...clips[0], to: 6 }, { ...clips[1], from: 1 }], shots)
  assert.equal(manual[0].to, 6)
  assert.equal(manual[1].from, 1)
  // fora de ordem não emenda
  assert.equal(continuityCuts([clips[1], clips[0]], shots).some((c) => c.seam), false)
})

test('legendas: linhas de até 42 caracteres e tempos dentro do bloco', () => {
  assert.deepEqual(wrapCaption('Ainda não. Só mais uma noite.'), ['Ainda não. Só mais uma noite.'])
  const long = wrapCaption('Esta é uma fala bem mais longa que precisa quebrar em mais de uma linha para caber na tela do celular sem cortar.')
  assert.ok(long.every((c) => c.split('\n').length <= 2 && c.split('\n').every((l) => l.length <= 42)))
  const srt = buildSrt([{ start: 20, end: 30, text: '"Ainda não. Só mais uma noite."' }, { start: 0, end: 5, text: '' }])
  assert.match(srt, /^1\n00:00:2\d,\d{3} --> 00:00:2\d,\d{3}\nAinda não\. Só mais uma noite\.\n$/)
  const [a, b] = srt.split('\n')[1].split(' --> ').map((t) => { const [h, m, s] = t.replace(',', '.').split(':').map(Number); return h * 3600 + m * 60 + s })
  assert.ok(a >= 20 && b <= 30 && b - a >= 1.4)
})

test('nome de arquivo sem acento nem símbolo', () => {
  assert.equal(fileSlug('A Última Luz: parte 2!'), 'A-Ultima-Luz-parte-2')
  assert.equal(fileSlug('***'), 'curta')
})
