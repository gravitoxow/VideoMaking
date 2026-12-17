// Regras de continuidade, montagem do prompt final, plano de edição e legendas.
// Tudo aqui é determinístico: roda na hora, sem IA e sem custo (por isso pode rodar a cada mudança).
//
// Por que existe (0.5.0): antes, a consistência de rosto/estilo e a continuidade dependiam só do LLM lembrar de
// copiar a descrição fixa e o estilo em cada bloco, e os erros de continuidade só apareciam pagando uma revisão do
// Diretor (ou pior, depois de pagar o vídeo). Agora o app garante o básico sozinho e aponta o resto antes de gastar.

export const FPS = 24

// ---------------- tempos dentro do prompt ("Shot 1 [0-4s]") ----------------

const TIMING = /\[(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*s\]/gi
const num = (s) => Number(String(s).replace(',', '.'))

/** Lista os intervalos [a-b s] citados no prompt. */
export function timings(prompt) {
  return [...String(prompt ?? '').matchAll(TIMING)].map((m) => ({ a: num(m[1]), b: num(m[2]) }))
}

/** Reescala os tempos do prompt quando a duração do bloco muda (ex.: 12 s → 15 s porque o modelo só faz 5/10/15). */
export function rescaleTimings(prompt, from, to) {
  if (!prompt || !(from > 0) || !(to > 0) || from === to) return prompt
  const k = to / from
  const r = (x) => {
    const v = Math.round(x * k * 2) / 2
    return Number.isInteger(v) ? String(v) : v.toFixed(1)
  }
  return String(prompt).replace(TIMING, (_, a, b) => `[${r(num(a))}-${r(num(b))}s]`)
}

/**
 * Duração que o modelo aceita mais próxima da pedida (empate: a maior). Sem modelo conhecido, só limita a 2–15 s.
 * Blocos passam de 15 s só se o modelo não tiver nenhuma duração menor.
 */
export function snapDuration(spec, d) {
  const want = Math.max(2, Math.min(15, Math.round(Number(d) || 10)))
  if (!spec) return want
  const list = spec.durations?.list
  if (list?.length) {
    const ok = list.filter((x) => x <= 15)
    const pool = ok.length ? ok : [Math.min(...list)]
    return [...pool].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a)[0]
  }
  const min = spec.durations?.min ?? 1
  const max = Math.min(15, spec.durations?.max ?? 15)
  return Math.max(min, Math.min(max, want))
}

/** Durações que fazem sentido mostrar na interface para o modelo escolhido. */
export function allowedDurations(spec) {
  const list = spec?.durations?.list?.filter((x) => x <= 15)
  if (list?.length) return [...list].sort((a, b) => a - b)
  const min = Math.max(2, spec?.durations?.min ?? 2)
  const max = Math.min(15, spec?.durations?.max ?? 15)
  const out = []
  for (let d = min; d <= max; d++) out.push(d)
  return out
}

// ---------------- prompt final do vídeo ----------------

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const has = (text, piece) => {
  const p = norm(piece).slice(0, 40)
  return p.length > 8 && norm(text).includes(p)
}

/**
 * Monta o prompt que vai para o modelo de vídeo:
 *  - [[CÓDIGO]] vira "Image N" ("@ImageN" no Muse Video 2, na ordem das imagens enviadas) ou o nome, se a imagem não vai junto;
 *  - "Continue from the first frame." quando há primeiro quadro;
 *  - legenda das referências com a descrição FIXA (lock) de cada uma, se o Diretor não a copiou;
 *  - o estilo do filme e a linha "Avoid:" se faltarem.
 * Assim rosto, roupa, cenário e look ficam iguais em todos os blocos mesmo se o Diretor esquecer.
 */
export function buildVideoPrompt(shot, { sent = [], all = [], style = {}, hasFirst = false, citation = 'plain' } = {}) {
  const img = (n) => (citation === 'at' ? `@Image${n}` : `Image ${n}`) // Muse Video 2 cita como @Image1
  const idx = new Map(sent.map((r, i) => [r.code, i + 1]))
  const names = new Map(all.map((r) => [r.code, r.name]))
  let body = String(shot.prompt ?? '').replace(/\[\[([A-Z0-9-]+)\]\]/g, (_, c) => (idx.has(c) ? img(idx.get(c)) : names.get(c) ?? c)).trim()
  body = body.replace(/^continue from the first frame\.?\s*/i, '')
  // Refs citadas mas sem imagem enviada (sem imagem, limite do modelo) ainda
  // recebem a descrição travada, para o modelo saber como a pessoa/lugar é.
  const cited = new Set([...String(shot.prompt ?? '').matchAll(/\[\[([A-Z0-9-]+)\]\]/g)].map((m) => m[1]))
  const legend = [
    ...(all.some(r=>r.kind==='location' && shot.refs?.includes(r.code)) ? ['Preserve the fixed layout, furniture, doors and props throughout camera moves. No mirrored sets or drifting objects.'] : []),
    ...sent.map((r, i) => (r.lock && !has(body, r.lock) ? `${img(i + 1)} is ${r.name}: ${r.lock.trim().replace(/\.$/, '')}.` : '')),
    ...all
      .filter((r) => cited.has(r.code) && !idx.has(r.code))
      .map((r) => (r.lock && !has(body, r.lock) ? `${r.name}: ${r.lock.trim().replace(/\.$/, '')}.` : '')),
  ]
    .filter(Boolean)
    .join(' ')
  const lines = body.split('\n')
  const head = lines.length > 1 ? lines[0] : ''
  const rest = lines.length > 1 ? lines.slice(1).join('\n') : body
  const parts = []
  if (hasFirst) parts.push('Continue from the first frame.')
  if (head) parts.push(head)
  if (legend) parts.push(legend)
  parts.push(rest)
  let out = parts.filter(Boolean).join('\n')
  if (style.look && !has(out, style.look)) out += `\nStyle: ${style.look.trim().replace(/\.$/, '')}.`
  const neg = String(style.negative ?? '').trim()
  if (!/\bavoid\s*:/i.test(out)) out += `\n${neg ? (/^avoid\s*:/i.test(neg) ? neg : `Avoid: ${neg}`) : 'Avoid: subtitles, text, watermarks, extra fingers, face distortion.'}`
  return out.trim()
}

// ---------------- checagem automática (lint) ----------------

const TEXT_WORDS = /\b(sign|signs|signboard|text|title|caption|subtitles?|letters?|writing|written|reads|headline|newspaper|label|screen shows|on-screen|logo)\b/i
const sceneKey = (s) => norm(s).replace(/[^a-z0-9à-ú ]/g, '')

/**
 * Procura problemas de continuidade e de produção antes de gastar. Devolve
 * [{ shot (1..n ou 0 = projeto), id, severity: 'alta'|'media'|'baixa', code, problem, fix }].
 * spec = modelo de vídeo escolhido (pode ser undefined).
 */
export function lintShots(p, spec, resolveSpec=()=>spec) {
  const out = []
  const add = (i, severity, code, problem, fix) => out.push({ shot: i + 1, id: p.shots[i]?.id ?? null, severity, code, problem, fix })
  const proj = (severity, code, problem, fix) => out.push({ shot: 0, id: null, severity, code, problem, fix })
  const refs = new Map(p.refs.map((r) => [r.code, r]))
  let chain = 0
  p.shots.forEach((s, i) => {
    const spec=resolveSpec(s)
    const durations=allowedDurations(spec)
    const prev = p.shots[i - 1]
    if (s.frameMode === 'prev_last') {
      chain++
      if (i === 0) add(i, 'alta', 'first-prev', 'O primeiro bloco não tem bloco anterior para continuar.', 'Use "Imagem de partida".')
      else if (prev && s.scene && prev.scene && sceneKey(s.scene) !== sceneKey(prev.scene))
        add(i, 'alta', 'cut-prev', `Continua o último quadro do bloco ${i}, mas muda de cena ("${prev.scene}" → "${s.scene}").`, 'Mudou de lugar ou de hora é corte: use "Imagem de partida".')
      if (chain > 3) add(i, 'media', 'long-chain', `${chain} blocos seguidos encadeados pelo último quadro: o rosto vai desviando a cada encadeamento.`, 'Reancore este bloco com "Imagem de partida".')
    } else chain = 0
    if (s.frameMode === 'start_image' && !String(s.startImage?.prompt ?? '').trim()) add(i, 'media', 'start-empty', 'Imagem de partida sem descrição.', 'Descreva o quadro inicial (quem, onde, enquadramento).')
    for (const c of s.refs) if (!refs.has(c)) add(i, 'alta', 'ref-missing', `Usa a referência ${c}, que não existe mais na bíblia.`, 'Tire o código do bloco ou recrie a referência.')
    const cited = [...new Set([...String(s.prompt ?? '').matchAll(/\[\[([A-Z0-9-]+)\]\]/g)].map((m) => m[1]))]
    for (const c of cited) {
      if (!refs.has(c)) add(i, 'alta', 'code-unknown', `O prompt cita [[${c}]], que não existe na bíblia.`, 'Troque pelo código certo.')
      else if (!s.refs.includes(c)) add(i, 'media', 'code-not-sent', `O prompt cita [[${c}]] mas a imagem dele não vai junto: o rosto/lugar pode sair diferente.`, `Marque ${c} nas referências do bloco.`)
    }
    const chars = s.refs.filter((c) => refs.get(c)?.kind === 'character').length
    if (chars > 3) add(i, 'media', 'crowd', `${chars} personagens no mesmo bloco: a IA confunde rostos.`, 'Divida em dois blocos ou deixe no máximo 2–3.')
    if (spec?.refImages != null && spec.refImages > 0 && s.refs.length > spec.refImages) add(i, 'media', 'too-many-refs', `${s.refs.length} referências, mas o modelo aceita ${spec.refImages}.`, 'Deixe só as que aparecem no bloco.')
    if (s.refs.length > 5) add(i, 'baixa', 'many-refs', `${s.refs.length} referências num bloco (o ideal é até 5).`, 'Deixe só quem aparece.')
    if (spec && !durations.includes(s.duration)) add(i, 'media', 'duration', `Duração de ${s.duration}s; o modelo faz ${durations.join(', ')}s.`, 'Clique em "Ajustar durações ao modelo".')
    const t = timings(s.prompt)
    if (!t.length && s.duration > 6) add(i, 'baixa', 'no-timing', 'Prompt sem tempos ("Shot 1 [0-4s] ...").', 'Divida em 2–4 planos com tempo para a IA não improvisar.')
    if (t.length) {
      const end = Math.max(...t.map((x) => x.b))
      if (Math.abs(end - s.duration) > 1) add(i, 'media', 'timing', `Os tempos do prompt vão até ${end}s, mas o bloco tem ${s.duration}s.`, 'Ajuste os tempos ou a duração.')
    }
    const words = String(s.prompt ?? '').split(/\s+/).filter(Boolean).length
    if (words < 20) add(i, 'media', 'short-prompt', 'Prompt muito curto: a IA vai inventar o que falta.', 'Descreva ação, câmera e luz de cada plano.')
    if (words > 260) add(i, 'baixa', 'long-prompt', `Prompt longo (${words} palavras).`, 'Corte para ~200 palavras: o modelo segue melhor.')
    const noAvoid = String(s.prompt ?? '').replace(/avoid\s*:.*$/gim, '')
    if (TEXT_WORDS.test(noAvoid)) add(i, 'media', 'text', 'O prompt pede algo escrito (placa, tela, título…): IA quase nunca escreve certo.', 'Tire o texto da cena e coloque na edição ("Para a edição").')
    if (s.dialogue?.trim() && !s.audio) add(i, 'baixa', 'mute-dialogue', 'Tem fala, mas o áudio do bloco está desligado.', 'Ligue o áudio do bloco ou use legenda.')
    if (s.audio && spec && !spec.audio) add(i, 'baixa', 'no-audio-model', 'Áudio pedido, mas este modelo não gera som.', 'Coloque o som na edição.')
    if (s.stale) add(i, 'media', 'stale', `O bloco ${i} foi refeito depois deste: o primeiro quadro não casa mais.`, 'Refaça este bloco para a continuidade ficar perfeita.')
    if (s.edited && s.status === 'done') add(i, 'baixa', 'edited', 'Você mudou o bloco depois de gerar o vídeo.', 'Clique em Refazer para gerar com as mudanças (cobra de novo).')
  })
  for (const r of p.refs) if (r.image && r.imageOutdated) proj('baixa', 'ref-outdated', `A descrição de ${r.code} mudou depois que a imagem foi feita.`, 'Refaça a imagem de referência para casar com a descrição.')
  if (spec && (!p.shots.length || p.shots.some(x=>!x.videoModel))) {
    if (!spec.frames?.includes('first_frame') && p.shots.some((s) => !s.videoModel && s.frameMode !== 'none'))
      proj('alta', 'model-frames', `${spec.name} não aceita primeiro quadro: sem continuidade entre blocos.`, 'Escolha um modelo com quadro inicial (ex.: HappyWan).')
    if (spec.aspects?.length && !spec.aspects.includes(p.idea.aspect)) proj('alta', 'model-aspect', `${spec.name} não faz ${p.idea.aspect}.`, 'Troque o modelo ou o formato.')
    if (spec.refImages === 0 && p.refs.length) proj('media', 'model-refs', `${spec.name} não aceita imagens de referência: o rosto depende só do primeiro quadro.`, 'Prefira um modelo com referências.')
  }
  const total = p.shots.reduce((a, s) => a + s.duration, 0)
  const target = Number(p.idea?.targetSeconds) || 0
  if (p.shots.length && target && Math.abs(total - target) > Math.max(10, target * 0.25))
    proj('baixa', 'length', `O filme soma ${total}s; a duração-alvo é ${target}s.`, total > target ? 'Corte blocos ou peça para replanejar mais curto.' : 'Peça para replanejar com mais blocos.')
  const rank = { alta: 0, media: 1, baixa: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.shot - b.shot)
}

// ---------------- plano de edição ----------------

const TRANSITIONS = ['cut', 'fade', 'dissolve']
const clamp = (v, lo, hi, d) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
}
const card = (x) =>
  x && typeof x === 'object' && String(x.text ?? '').trim()
    ? { text: String(x.text).slice(0, 120), sub: String(x.sub ?? '').slice(0, 160), seconds: clamp(x.seconds, 1.5, 6, 3) }
    : null

/**
 * Valida e atualiza um plano de edição. Os clipes apontam para o bloco pelo id (shotId): reordenar, apagar ou
 * criar blocos depois do plano não troca mais um bloco por outro. Blocos novos entram no fim; apagados saem.
 * Devolve { plan, added: n } (added = blocos que não estavam no plano).
 */
export function normalizeEditPlan(raw, shots) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const byId = new Map(shots.map((s) => [s.id, s]))
  const seen = new Set()
  const clips = []
  for (const c of Array.isArray(src.clips) ? src.clips : []) {
    if (!c || typeof c !== 'object') continue
    const id = byId.has(c.shotId) ? c.shotId : shots[Number(c.shot) - 1]?.id
    if (!id || seen.has(id)) continue
    seen.add(id)
    const s = byId.get(id)
    const from = clamp(c.from, 0, 60, 0)
    let to = c.to == null || c.to === '' ? null : clamp(c.to, 0, 60, null)
    if (to != null && to <= from + 0.3) to = null
    let transition = TRANSITIONS.includes(c.transition) ? c.transition : 'cut'
    if (s.frameMode === 'prev_last') transition = 'cut' // continuação direta: sempre corte seco
    clips.push({ shotId: id, from, to, transition, transitionSec: clamp(c.transitionSec, 0.2, 1.5, 0.6) })
  }
  let added = 0
  for (const s of shots)
    if (!seen.has(s.id)) {
      clips.push({ shotId: s.id, from: 0, to: null, transition: 'cut', transitionSec: 0.6 })
      added++
    }
  const plan = {
    clips,
    titleCard: card(src.titleCard),
    endCard: card(src.endCard),
    fade: clamp(src.fade, 0, 2, 0.6),
    music: { mood: String(src.music?.mood ?? '').slice(0, 300), volume: clamp(src.music?.volume, 0, 1, 0.25) },
    notes: String(src.notes ?? '').slice(0, 2000),
  }
  return { plan, added }
}

/**
 * Corte de continuidade perfeito entre blocos encadeados pelo último quadro:
 *  - o bloco anterior termina exatamente no quadro que virou o primeiro quadro do próximo;
 *  - o próximo pula o próprio primeiro quadro (que é igual), para não "congelar" um quadro na emenda.
 * Só ajusta o que você não mexeu (corte manual do usuário vence). Devolve os clipes com from/to finais e "seam".
 */
export function continuityCuts(clips, shots) {
  const byId = new Map(shots.map((s) => [s.id, s]))
  const out = clips.map((c) => ({ ...c }))
  for (let i = 0; i < out.length - 1; i++) {
    const a = byId.get(out[i].shotId)
    const b = byId.get(out[i + 1].shotId)
    const k = shots.indexOf(b)
    if (!a || !b || b.frameMode !== 'prev_last' || shots[k - 1] !== a || b.stale) continue
    if (out[i].to == null && Number.isFinite(a.lastFrameAt)) out[i].to = Math.round((a.lastFrameAt + 1 / FPS) * 1000) / 1000
    if (!out[i + 1].from) out[i + 1].from = Math.round((1 / FPS) * 1000) / 1000
    out[i + 1].transition = 'cut'
    out[i + 1].seam = true
  }
  return out
}

// ---------------- legendas (.srt) ----------------

const tc = (t) => {
  const ms = Math.max(0, Math.round(t * 1000))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const r = ms % 1000
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`
}

/** Quebra em linhas de até ~42 caracteres (padrão de legenda), no máximo 2 por legenda. */
export function wrapCaption(text, max = 42) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ')
  const lines = []
  let cur = ''
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w
    if (t.length > max && cur) {
      lines.push(cur)
      cur = w
    } else cur = t
  }
  if (cur) lines.push(cur)
  const cues = []
  for (let i = 0; i < lines.length; i += 2) cues.push(lines.slice(i, i + 2).join('\n'))
  return cues
}

/**
 * Gera o .srt a partir das falas dos blocos e de onde cada bloco caiu no filme montado.
 * entries: [{ start, end, text }] em segundos do filme final. O tempo exato da fala dentro do bloco não é conhecido,
 * então a fala ocupa o trecho do bloco (com folga nas pontas) e é dividida em partes iguais se for longa.
 */
export function buildSrt(entries) {
  const cues = []
  for (const e of entries) {
    const text = String(e.text ?? '').trim().replace(/^["“]|["”]$/g, '')
    if (!text || !(e.end > e.start)) continue
    const parts = wrapCaption(text)
    // tempo de leitura (~14 caracteres/s), entre 1,5 e 6 s por legenda, centralizado no trecho do bloco
    const lens = parts.map((t) => Math.min(6, Math.max(1.5, t.length / 14 + 0.8)))
    const room = Math.max(0.5, e.end - e.start - 0.4)
    const k = Math.min(1, room / lens.reduce((x, y) => x + y, 0))
    const total = lens.reduce((x, y) => x + y * k, 0)
    let t0 = e.start + (e.end - e.start - total) / 2
    parts.forEach((t, i) => {
      const d = lens[i] * k
      cues.push({ a: t0, b: t0 + d - 0.05, t })
      t0 += d
    })
  }
  return cues.map((c, i) => `${i + 1}\n${tc(c.a)} --> ${tc(c.b)}\n${c.t}\n`).join('\n')
}

// ---------------- nomes de arquivo ----------------

export function fileSlug(s, fallback = 'curta') {
  return (
    String(s ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || fallback
  )
}
