// Chamadas de texto (o "Diretor") pela OpenRouter, com a mesma chave do app.
import { config } from '../core.mjs'
import { checkBudget } from '../spend.mjs'

export async function chat({ model, system, user, messages, temperature = 0.8, maxTokens = 12000 }) {
  const c = config()
  if (!c.apiKey) throw new Error('Chave da OpenRouter não configurada. Salve a chave nas Configurações do app.')
  const msgs = messages ?? [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
  // O Diretor também respeita o limite diário: confere com o custo MÁXIMO possível desta chamada.
  checkBudget(chatCostCeiling(model, msgs, maxTokens))
  const res = await fetch(`${c.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'VideoMaking Studio' },
    body: JSON.stringify({ model, messages: msgs, temperature, max_tokens: maxTokens, usage: { include: true } }),
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    let m = t
    try {
      m = JSON.parse(t)?.error?.message ?? t
    } catch {
      /* texto */
    }
    throw new Error(`Diretor (${model}) falhou: ${res.status} ${String(m).slice(0, 300)}`)
  }
  const j = await res.json()
  const text = j.choices?.[0]?.message?.content
  const finish = j.choices?.[0]?.finish_reason ?? j.choices?.[0]?.native_finish_reason ?? null
  if (!text) throw new Error('O Diretor não devolveu texto. Tente de novo ou troque o modelo nas configurações do Estúdio.')
  return { text: String(text).trim(), cost: j.usage?.cost ?? null, truncated: finish === 'length' || finish === 'max_tokens' }
}

/**
 * Teto do custo de uma chamada (US$): texto enviado (~3,5 caracteres por token) + todos os tokens de resposta permitidos,
 * pelo preço da lista de modelos. null quando o preço não é conhecido (aí só barra se o dia já estourou).
 */
export function chatCostCeiling(model, messages, maxTokens) {
  const m = cache.data.find((x) => x.id === model)
  if (!m || !(m.promptPrice || m.completionPrice)) return null
  const chars = messages.reduce((a, x) => a + (typeof x.content === 'string' ? x.content.length : JSON.stringify(x.content ?? '').length), 0)
  return Math.round(((chars / 3.5) * m.promptPrice + maxTokens * m.completionPrice) / 1e4) / 100
}

/** Extrai o primeiro objeto/array JSON de uma resposta (aceita ```json ... ``` e texto em volta). */
export function parseJson(text) {
  let t = text.trim()
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1].trim()
  const start = t.search(/[[{]/)
  if (start > 0) t = t.slice(start)
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'))
  if (end >= 0) t = t.slice(0, end + 1)
  return JSON.parse(t)
}

/** Pede JSON; se vier quebrado, pede uma vez para o modelo consertar. */
export async function chatJson(opts) {
  const first = await chat(opts)
  try {
    return { data: parseJson(first.text), cost: first.cost }
  } catch {
    // resposta cortada no limite de tamanho: pedir "conserte o JSON" não adianta (e cobraria de novo)
    if (first.truncated) throw Object.assign(new Error('A resposta do Diretor foi cortada por ser longa demais. Tente de novo; se repetir, peça um filme mais curto ou troque o modelo do Diretor.'), { cost: first.cost })
    const base = opts.messages ?? [
      { role: 'system', content: opts.system },
      { role: 'user', content: opts.user },
    ]
    const second = await chat({
      ...opts,
      temperature: 0.2,
      messages: [...base, { role: 'assistant', content: first.text }, { role: 'user', content: 'Isso não é JSON válido. Devolva SOMENTE o JSON completo e válido, sem comentários nem markdown.' }],
    })
    return { data: parseJson(second.text), cost: (first.cost ?? 0) + (second.cost ?? 0) }
  }
}

let cache = { at: 0, data: [] }

export async function listTextModels(force = false) {
  if (!force && Date.now() - cache.at < 10 * 60_000 && cache.data.length) return cache.data
  const c = config()
  const res = await fetch(`${c.baseUrl}/models`, { headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {} })
  if (!res.ok) throw new Error(`Falha ao listar modelos (${res.status})`)
  const j = await res.json()
  const data = (j.data ?? [])
    .filter((m) => (m.architecture?.output_modalities ?? ['text']).includes('text'))
    .map((m) => ({ id: m.id, name: m.name, created: m.created ?? 0, promptPrice: Number(m.pricing?.prompt ?? 0) * 1e6, completionPrice: Number(m.pricing?.completion ?? 0) * 1e6 }))
  cache = { at: Date.now(), data }
  return data
}

const newest = (models, re, not) => models.filter((m) => re.test(m.id) && !(not && not.test(m.id))).sort((a, b) => b.created - a.created)[0]?.id

/** Sugestões automáticas: o Gemini Flash, o Sonnet e o Opus mais novos da OpenRouter. */
export function picks(models) {
  const flash = newest(models, /^google\/gemini.*flash/, /image|lite|tts|live|audio|thinking|exp/) || newest(models, /^google\/gemini/, /image|tts|live|audio/) || 'openrouter/auto'
  const sonnet = newest(models, /^anthropic\/claude.*sonnet/) || newest(models, /^anthropic\/claude/, /haiku/) || flash
  const opus = newest(models, /^anthropic\/claude.*opus/) || sonnet
  return { flash, sonnet, opus }
}

export const PRESETS = {
  cheap: { fast: 'flash', smart: 'flash' },
  balanced: { fast: 'flash', smart: 'sonnet' },
  max: { fast: 'flash', smart: 'opus' },
}

/** Modelo de cada papel ("fast" = ideias/rascunhos, "smart" = roteiro final, bíblia e shots). */
export function resolveRoles(models, s) {
  const p = picks(models)
  const preset = PRESETS[s.directorPreset] ?? PRESETS.balanced
  const smart = s.directorSmart || p[preset.smart]
  return { fast: s.directorFast || p[preset.fast], smart, editor: s.editorModel || smart }
}

const FAMS = [
  { key: 'opus', re: /^anthropic\/claude.*opus/, tag: 'Top', note: 'Máxima qualidade' },
  { key: 'sonnet', re: /^anthropic\/claude.*sonnet/, tag: 'Top', note: 'Muito bom e equilibrado' },
  { key: 'haiku', re: /^anthropic\/claude.*haiku/, tag: 'Barato', note: 'Rápido e barato' },
  { key: 'gem-pro', re: /^google\/gemini.*pro/, not: /image|tts|live|audio/, tag: 'Top', note: 'Muito forte, janela enorme' },
  { key: 'gem-flash', re: /^google\/gemini.*flash/, not: /image|lite|tts|live|audio|thinking|exp/, tag: 'Barato', note: 'Rápido e barato' },
  { key: 'gpt', re: /^openai\/gpt-\d+(\.\d+)?$/, tag: 'Top', note: 'Flagship da OpenAI' },
  { key: 'grok', re: /^x-ai\/grok-\d+(\.\d+)?$/, tag: 'Top', note: 'Flagship da xAI' },
  { key: 'deepseek', re: /^deepseek\/deepseek-(chat|r1|v)/, tag: 'Barato', note: 'Muito barato' },
]

/** Seleção curada (o mais novo de cada família) com selos; "all" continua disponível para busca. */
export function describeText(models) {
  const now = Date.now() / 1000
  const chosen = []
  for (const f of FAMS) {
    const m = models.filter((x) => f.re.test(x.id) && !(f.not && f.not.test(x.id))).sort((a, b) => b.created - a.created)[0]
    if (m) chosen.push({ ...m, family: f.key, badges: [f.tag], note: f.note })
  }
  const newest = [...chosen].sort((a, b) => b.created - a.created)[0]
  for (const c of chosen) if ((c.created && now - c.created < 60 * 86400) || c === newest) c.badges.push('Novo')
  return chosen
}
