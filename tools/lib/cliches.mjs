// Fiscal de clichês: aponta no texto do prompt o que costuma dar "cara de IA". Roda no computador, sem IA e sem custo.
// Só avisa: quem quiser um pôr do sol dourado em câmera lenta continua podendo pedir.

const RULES = [
  {
    code: 'label',
    re: /\b(cinematic(ally)?|photo-?realistic|photo-?real|hyper-?realistic|hyper-?real|ultra-?realistic|masterpiece|stunning|breathtaking|epic|award-winning|high quality|highly detailed|[48]k)\b|\b(cinematogr[aá]fic[oa]s?|hiper-?realistas?|fotorrealistas?|obra-prima|deslumbrantes?|[eé]pic[oa]s?|alta qualidade)(?![\p{L}])/giu,
    why: 'Elogio não diz nada à câmera.',
    fix: 'Troque pela luz, pela posição da câmera e pela lente.',
  },
  {
    code: 'palette',
    re: /\b(teal[- ]?(and|&|-|\/)?[- ]?orange|golden[- ]hour|(soft )?rim light(ing)?|volumetric (light|lighting|fog)|god rays|lens flares?)\b|\b(hora dourada|luz dourada)(?![\p{L}])/giu,
    why: 'É a luz que todo vídeo de IA usa.',
    fix: 'Diga de onde vem a luz desta cena, de que lado e o que fica no escuro.',
  },
  {
    code: 'blur',
    re: /\b(shallow (depth of field|dof|focus)|bokeh|blurr(y|ed) background)\b|\b(fundo desfocado|pouca profundidade de campo)(?![\p{L}])/giu,
    why: 'Fundo desfocado em todo plano esconde o lugar.',
    fix: 'Deixe o cenário em foco ou diga o que precisa ficar fora de foco.',
  },
  {
    code: 'push',
    re: /\b((slow|gentle|subtle|smooth)(ly)? (push(es)?[- ]?in|dolly[- ]?in|zoom[- ]?in|orbit|pan))\b|\b((push[- ]?in|zoom) (lento|suave)|(c[aâ]mera )?orbitando)(?![\p{L}])/giu,
    why: 'Câmera que desliza sem motivo parece automática.',
    fix: 'Use câmera parada ou diga o que ela segue.',
  },
  {
    code: 'slowmo',
    re: /\b(slow[- ]?mo(tion)?)\b|\b(c[aâ]mera lenta)(?![\p{L}])/giu,
    why: 'Câmera lenta tira o peso do movimento.',
    fix: 'Peça velocidade normal, a não ser que a cena precise.',
  },
  {
    code: 'emotion',
    re: /\b((looks?|looking|feels?|feeling|is|seems?) (sad|happy|excited|nervous|scared|afraid|angry|tense|worried|hopeful|curious)|(sad|excited|emotional|determined|hopeful) (expression|look|face))\b|\b((parece|est[aá]|fica) (triste|feliz|animad[oa]|nervos[oa]|assustad[oa]|com medo|tens[oa]|preocupad[oa]))(?![\p{L}])/giu,
    why: 'Emoção com nome vira careta.',
    fix: 'Troque por um gesto que se vê: limpa a mão na calça, desvia o olhar.',
  },
]

/** Tira o que o prompt manda evitar ("Avoid: ...", "no slow motion"): pedir para NÃO fazer não é clichê. */
const wanted = (text) =>
  String(text ?? '')
    .replace(/\b(avoid|evite|evitar)\s*:.*$/gim, '')
    .replace(/\b(no|not|without|never|sem|nada de)\s+(slow[- ]?mo(tion)?|c[aâ]mera lenta|lens flares?|bokeh|rim light(ing)?|fundo desfocado|blurr(y|ed) background)/giu, '')

/** Devolve [{ code, found: ['cinematic'], why, fix }], no máximo um item por tipo de clichê. */
export function findCliches(text) {
  const t = wanted(text)
  return RULES.flatMap(({ code, re, why, fix }) => {
    const found = [...new Set([...t.matchAll(re)].map((m) => m[0].toLowerCase()))]
    return found.length ? [{ code, found, why, fix }] : []
  })
}

const MOVES = [
  ['aproximação', /\b(push(es)?[- ]?in|dolly[- ]?in|zoom[- ]?in)\b/i],
  ['órbita', /\borbit(s|ing)?\b/i],
  ['câmera na mão', /\bhand-?held\b/i],
  ['travelling', /\b(tracking|track(s)? (with|alongside)|dolly (left|right))\b/i],
  ['panorâmica', /\bpans?\b/i],
]
/** Nome do movimento de câmera do plano, ou '' (parada também devolve '': repetir câmera parada não incomoda). */
export const cameraMove = (text) => MOVES.find(([, re]) => re.test(wanted(text)))?.[0] ?? ''

/** O prompt já fala da velocidade do movimento? */
export const hasSpeed = (text) => /slow[- ]?mo|time-?lapse|hyper-?lapse|speed ramp|real[- ]?time|(normal|regular) speed/i.test(String(text ?? ''))
