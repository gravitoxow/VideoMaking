// Acabamento do filme: cartelas e legendas (libass, com a fonte que vem no app), cor equilibrada na cena e visuais.
// Só monta textos de filtro e arquivos .ass; quem executa o ffmpeg é edit.mjs.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_ROOT } from '../lib/paths.mjs'

const FONTS = join(APP_ROOT, 'tools', 'assets', 'fonts')

/** Copia as fontes para a pasta de trabalho: o ffmpeg roda dentro dela e recebe só nomes relativos (sem C:\ nos filtros). */
export function prepareFonts(work) {
  const dir = join(work, 'fonts')
  mkdirSync(dir, { recursive: true })
  if (existsSync(FONTS)) for (const f of readdirSync(FONTS)) if (f.endsWith('.ttf')) copyFileSync(join(FONTS, f), join(dir, f))
}

const clock = (t) => {
  const cs = Math.max(0, Math.round(t * 100))
  const p = (n) => String(n).padStart(2, '0')
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`
}
// chaves e barras são comandos no formato ASS: o texto do usuário nunca pode virar comando
const plain = (t) => String(t ?? '').replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\r?\n/g, '\\N')

function ass(w, h, styles, events) {
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w}`, `PlayResY: ${h}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events.map((e) => `Dialogue: 0,${clock(e.a)},${clock(e.b)},${e.style},,0,0,0,,${e.text}`), '',
  ].join('\n')
}
const style = (name, { font = 'Inter', size, color = '&H00F2F4F5', outline = 0, shadow = 0, align = 5, margin = 0, v = 0, spacing = 0, bold = true }) =>
  `Style: ${name},${font},${Math.round(size)},${color},${color},&H00000000,&H80000000,${bold ? -1 : 0},0,0,0,100,100,${spacing},0,1,${outline},${shadow},${align},${Math.round(margin)},${Math.round(margin)},${Math.round(v)},1`

/** Cartela de abertura/encerramento. Títulos longos diminuem para caber em duas linhas. */
export function writeCard(work, name, card, w, h, seconds) {
  const short = Math.min(w, h)
  const len = Math.max(8, String(card.text).length)
  const size = Math.max(short * 0.05, Math.min(short * 0.13, (w * 0.8 * 1.7) / len))
  const fade = `{\\fad(500,350)}`
  const sub = card.sub ? `\\N{\\rSub}\\N${plain(card.sub)}` : ''
  writeFileSync(
    join(work, name),
    ass(w, h, [style('Main', { size, margin: w * 0.08, spacing: 0.5 }), style('Sub', { font: 'Inter SemiBold', size: short * 0.036, color: '&H00A8ADB2', margin: w * 0.1, bold: false })], [{ a: 0, b: seconds, style: 'Main', text: `${fade}${plain(card.text)}${sub}` }]),
  )
  return `ass=${name}:fontsdir=fonts`
}

/** Legendas gravadas na imagem. cues: [{ a, b, t }] em segundos do filme. */
export function writeCaptions(work, name, cues, w, h, bars = false) {
  const short = Math.min(w, h)
  const vertical = h > w
  writeFileSync(
    join(work, name),
    ass(
      w, h,
      [style('Cap', { font: 'Inter SemiBold', size: short * (vertical ? 0.058 : 0.048), outline: short * 0.0035, shadow: short * 0.0015, align: 2, margin: w * 0.08, v: h * (vertical ? 0.18 : bars ? 0.155 : 0.07), bold: false })],
      cues.map((c) => ({ a: c.a, b: c.b, style: 'Cap', text: plain(c.t) })),
    ),
  )
  return `ass=${name}:fontsdir=fonts`
}

/** Título da thumbnail: grande, no terço esquerdo, com sombra para ler no celular. */
export function writeThumbTitle(work, name, text) {
  const words = plain(text).toUpperCase().split(/\s+/)
  const longest = Math.max(...words.map((x) => x.length), 4)
  const size = Math.min(190, 760 / (longest * 0.62))
  writeFileSync(join(work, name), ass(1280, 720, [style('T', { size, outline: 6, shadow: 4, align: 4, margin: 56 })], [{ a: 0, b: 10, style: 'T', text: words.join('\\N') }]))
  return `ass=${name}:fontsdir=fonts`
}

const PRESET = {
  cinema: "curves=all='0/0 0.25/0.22 0.75/0.79 1/1',colorbalance=rs=-0.04:bs=0.05:rh=0.05:bh=-0.05",
  warm: 'colorbalance=rm=0.05:bm=-0.05:rh=0.04:bh=-0.04,eq=saturation=1.05',
  cold: 'colorbalance=rm=-0.04:bm=0.05:bs=0.04,eq=saturation=0.92',
  noir: "hue=s=0,curves=all='0/0 0.3/0.22 0.7/0.8 1/1'",
  dream: "curves=all='0/0.05 0.5/0.54 1/0.98',eq=saturation=0.9",
}

/**
 * Acabamento de película para um quadro já no tamanho final (ampliar depois estragaria o grão):
 * menos saturação e nitidez, pretos e brancos menos duros, brilho avermelhado em volta das luzes e grão só na luminância.
 * É um trecho de filtergraph com ramos próprios: entra em qualquer cadeia, com uma entrada e uma saída.
 */
export function filmFilter(w, h, { mono = false } = {}) {
  const k = Math.min(w, h) / 1080
  const even = (x) => Math.max(2, Math.round(x / 2) * 2)
  const glow = mono ? 'rr=0.15:gg=0.15:bb=0.15' : 'rr=0.26:gg=0.13:bb=0.07'
  // pretos um pouco abertos, sombras mais fundas e branco que não estoura
  const tone = "lutyuv=y='clip(16+(val-16)*0.936+4.8-5.4*sin(PI*clip((val-16)/219\\,0\\,1))*lt(val\\,126)\\,16\\,235)'"
  return [
    `format=yuv420p,eq=saturation=${mono ? 0 : 0.82},${tone},unsharp=3:3:-0.6:3:3:0,split[fa][fb]`,
    `[fb]scale=${even(w / 4)}:${even(h / 4)},format=gbrp,curves=all='0/0 0.68/0 0.95/0.8 1/1',gblur=sigma=${(5 * k).toFixed(2)},colorchannelmixer=${glow},format=yuv420p,lutyuv=y=val+112,scale=${w}:${h}:flags=bilinear[fh]`,
    '[fa][fh]blend=all_mode=grainmerge[fg]',
    // 1,5 s de grão repetido: ninguém percebe, e a montagem fica quase duas vezes mais rápida
    `color=c=gray:s=${even(w / 1.5)}x${even(h / 1.5)}:r=24:d=1.5,format=gray,noise=alls=26:allf=t,gblur=sigma=0.6,scale=${w}:${h}:flags=bilinear,format=yuv420p,loop=loop=-1:size=36:start=0[fn]`,
    '[fg][fn]blend=c0_mode=softlight:c0_opacity=0.55:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1:shortest=1',
  ].join(';')
}

/** Visual do filme inteiro, na ordem: cor, vinheta, película (ou grão simples), tarjas. */
export function lookFilter(look = {}, w, h) {
  const out = []
  if (PRESET[look.preset]) out.push(PRESET[look.preset])
  if (look.vignette) out.push('vignette=angle=PI/6')
  if (look.film) out.push(filmFilter(w, h, { mono: look.preset === 'noir' }))
  else if (look.grain) out.push('noise=c0s=7:c0f=t')
  const bar = Math.round((h - w / 2.39) / 4) * 2
  if (look.letterbox && w > h && bar > 4) out.push(`drawbox=x=0:y=0:w=iw:h=${bar}:color=black:t=fill,drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:color=black:t=fill`)
  return out.join(',')
}

const clamp = (v, m) => Math.max(-m, Math.min(m, v))
/**
 * Aproxima a cor dos planos da mesma cena. stats[i] = { y, u, v } médios; groups[i] = cena; seams[i] = emenda exata.
 * Planos emendados recebem o MESMO ajuste (senão a emenda apareceria), a correção é parcial e tem teto: uma luz que
 * apaga de propósito continua apagando. Devolve um filtro por item (ou '').
 */
export function matchScene(stats, groups, seams) {
  const chain = []
  groups.forEach((_, i) => (chain[i] = i > 0 && seams[i] ? chain[i - 1] : i))
  const avg = (ids, k) => ids.reduce((a, i) => a + stats[i][k], 0) / ids.length
  return groups.map((g, i) => {
    if (!g || !stats[i]) return ''
    const same = groups.map((x, k) => k).filter((k) => groups[k] === g && stats[k])
    const mine = same.filter((k) => chain[k] === chain[i])
    if (same.length === mine.length) return ''
    const d = { y: clamp((avg(same, 'y') - avg(mine, 'y')) * 0.5, 9), u: clamp((avg(same, 'u') - avg(mine, 'u')) * 0.7, 5), v: clamp((avg(same, 'v') - avg(mine, 'v')) * 0.7, 5) }
    if (Math.abs(d.y) < 0.8 && Math.abs(d.u) < 0.4 && Math.abs(d.v) < 0.4) return ''
    const f = (x) => (x >= 0 ? `+${x.toFixed(2)}` : x.toFixed(2))
    return `lutyuv=y=clip(val${f(d.y)}\\,16\\,235):u=val${f(d.u)}:v=val${f(d.v)}`
  })
}
