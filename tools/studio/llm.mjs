// Chamadas de texto (o "Diretor") pela OpenRouter, com a mesma chave do app.
import { config } from '../core.mjs'
import { reserve, commitReservation, settleSpend, markReservationUncertain, releaseReservation } from '../spend.mjs'

export async function chat({ model, system, user, messages, temperature = 0.8, maxTokens = 6000, billing, images = 0 }) {
  const c = config()
  if (!c.apiKey) throw new Error('Chave da OpenRouter não configurada. Salve a chave nas Configurações do app.')
  const msgs = messages ?? [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
  const ceiling = chatCostCeiling(model, msgs, maxTokens, images)
  if (ceiling == null) throw new Error('Preço de texto indisponível. Sincronize os modelos ou escolha um modelo com preço conhecido.')
  billing?.check(ceiling)
  const key = reserve({ usd: ceiling, model, source: 'studio-llm' })
  let res, j
  try {
    res = await fetch(`${c.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'VideoMaking Studio' },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        model,
        ...(cache.data.find((m) => m.id === model)?.reasoning ? { reasoning: { effort: 'low' } } : {}),
        messages: msgs,
        temperature,
        max_tokens: maxTokens,
        usage: { include: true },
      }),
    })
    if (!res.ok) {
      if (res.status >= 500) throw new Error('Falha do provedor')
      releaseReservation(key)
      const detail = providerMessage(await res.text().catch(() => ''))
      throw new Error(
        'Diretor (' +
          model +
          '): HTTP ' +
          res.status +
          '. ' +
          (detail ? detail + ' ' : '') +
          (res.status === 429 ? 'Limite de requisições atingido. Aguarde antes de retomar.' : res.status === 402 ? 'Saldo insuficiente na OpenRouter.' : 'Confira o saldo e a chave, ou ' + TROCAR),
      )
    }
    j = await res.json()
  } catch (err) {
    if (res && !res.ok && res.status < 500) throw err
    markReservationUncertain(key, 'Diretor sem resposta')
    billing?.record(ceiling, key, true)
    throw new Error('Envio sem confirmação. Reservei o custo estimado. Confira a atividade da OpenRouter antes de retomar.')
  }
  const reported = j?.usage?.cost
  const known = Number.isFinite(reported) && reported >= 0
  const cost = known ? reported : ceiling
  commitReservation(key, key)
  if (known) settleSpend(key, cost)
  billing?.record(cost, key, !known)
  return completion(j, model, cost)
}

const TROCAR = 'troque o modelo no botão "Diretor", no topo do Estúdio.'

/** Mensagem de erro que a OpenRouter devolve (JSON ou texto), curta e sem quebras. */
function providerMessage(body) {
  let m = body
  try {
    m = JSON.parse(body)?.error?.message ?? ''
  } catch {
    /* texto puro */
  }
  return String(m ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

export function completion(j, model, cost) {
  const c = j?.choices?.[0]
  const finish = [c?.finish_reason, c?.native_finish_reason].filter(Boolean).join(' ').toLowerCase()
  const content = c?.message?.content
  const text = (
    Array.isArray(content)
      ? content.map((part) => (typeof part === 'string' ? part : ['text', 'output_text'].includes(part?.type) ? part.text : '')).join('')
      : typeof content === 'string'
        ? content
        : typeof c?.text === 'string'
          ? c.text
          : ''
  ).trim()
  const fail = (msg) => {
    throw Object.assign(new Error('Diretor (' + model + '): ' + msg), { cost })
  }
  const err = j?.error ?? c?.error
  const reasoned = !!(c?.message?.reasoning || c?.message?.reasoning_details?.length || j?.usage?.completion_tokens_details?.reasoning_tokens)
  if (err || finish.includes('error')) {
    const detail = providerMessage(JSON.stringify({ error: err ?? {} }))
    fail('falha do provedor' + (err?.code ? ' ' + err.code : '') + (detail ? ' (' + detail + ')' : '') + '. Confira a atividade da OpenRouter antes de tentar de novo, ou ' + TROCAR)
  }
  if (c?.message?.refusal || /filter|safety|refusal|blocked/.test(finish)) fail('resposta bloqueada pelo provedor. Revise o conteúdo do roteiro.')
  if (/length|max_tokens|max_output_tokens/.test(finish))
    fail(
      !text && reasoned
        ? 'o modelo gastou o limite de tokens pensando e não escreveu a resposta. Tente de novo ou ' + TROCAR
        : 'limite de tokens atingido antes do fim da resposta. Tente de novo ou ' + TROCAR,
    )
  if (!text)
    fail(
      reasoned
        ? 'o modelo consumiu tokens em raciocínio sem entregar o resultado. Tente de novo ou ' + TROCAR
        : 'o modelo não devolveu texto (ele pode não ser um modelo de texto). Nenhum reenvio automático: ' + TROCAR,
    )
  return { text, cost, truncated: false }
}

/**
 * Reserva estimada (US$): texto, quadros e tokens de resposta permitidos,
 * pelo preço da lista de modelos. null bloqueia modelos sem preço conhecido.
 */
export function chatCostCeiling(model, messages, maxTokens, images = 0) {
  const m = cache.data.find((x) => x.id === model)
  if (!m?.priced || (images && !m.vision)) return null
  const chars = messages.reduce(
    (a, x) => a + (typeof x.content === 'string' ? x.content.length : (x.content ?? []).reduce((n, part) => n + (part.text?.length ?? 0), 0)),
    0,
  )
  return Math.ceil(((chars / 2 + 100 + images * 1800) * m.promptPrice + maxTokens * m.completionPrice) / 100) / 10000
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

// Uma única tentativa. Nunca pagar novamente para reparar JSON.
export async function chatJson(opts) {
  const r = await chat(opts)
  try {
    return { data: parseJson(r.text), cost: r.cost }
  } catch {
    throw new Error('JSON inválido do Diretor. Nenhuma tentativa extra foi cobrada automaticamente. Retome ou edite os planos manualmente.')
  }
}

let cache = { at: 0, data: [] }

// Ids de modelos de mídia (vídeo, imagem, áudio). Só decidem quando a lista não informa as saídas do modelo,
// e protegem a escolha automática do Diretor.
const MEDIA_ID = /omni|veo|video|image|imagen|tts|audio|lyria|live|realtime|transcri|embed/i

/**
 * O Diretor precisa de um modelo que responda SÓ com texto. "Google: Gemini Omni 1.2 Flash" está em /models com
 * saída texto+VÍDEO e o id bate com "gemini...flash": virava o Diretor automático e não devolvia texto (0.9.2).
 */
export function isTextModel(m) {
  const out = m?.architecture?.output_modalities
  if (Array.isArray(out) && out.length) return out.every((x) => x === 'text')
  return !MEDIA_ID.test(String(m?.id ?? ''))
}

export async function listTextModels(force = false) {
  if (!force && Date.now() - cache.at < 10 * 60_000 && cache.data.length) return cache.data
  const c = config()
  const res = await fetch(`${c.baseUrl}/models`, { headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {} })
  if (!res.ok) throw new Error(`Falha ao listar modelos (${res.status})`)
  const j = await res.json()
  const data = (j.data ?? [])
    .filter(isTextModel)
    .map((m) => ({
      id: m.id,
      name: m.name,
      priced: ['prompt', 'completion'].every((k) => m.pricing?.[k] != null && Number.isFinite(Number(m.pricing[k])) && Number(m.pricing[k]) >= 0),
      vision: m.architecture?.input_modalities?.includes('image'),
      reasoning: m.supported_parameters?.includes('reasoning'),
      created: m.created ?? 0,
      promptPrice: Number(m.pricing?.prompt ?? 0) * 1e6,
      completionPrice: Number(m.pricing?.completion ?? 0) * 1e6,
    }))
  cache = { at: Date.now(), data }
  return data
}

const newest = (models, re, not) =>
  models.filter((m) => re.test(m.id) && !MEDIA_ID.test(m.id) && !(not && not.test(m.id))).sort((a, b) => b.created - a.created)[0]?.id

/** Sugestões automáticas: o Gemini Flash, o Sonnet e o Opus mais novos da OpenRouter (só modelos de texto). */
export function picks(models) {
  const sonnet = newest(models, /^anthropic\/claude.*sonnet/) || newest(models, /^anthropic\/claude/, /haiku/)
  const flash = newest(models, /^google\/gemini.*flash/, /lite|thinking|exp/) || newest(models, /^google\/gemini/) || newest(models, /^anthropic\/claude.*haiku/) || sonnet || 'openrouter/auto'
  const opus = newest(models, /^anthropic\/claude.*opus/) || sonnet || flash
  return { flash, sonnet: sonnet || flash, opus }
}

export const PRESETS = {
  balanced: { fast: 'flash', smart: 'sonnet' },
  max: { fast: 'flash', smart: 'opus' },
}

/**
 * Modelo de cada papel ("fast" = ideias/revisões, "smart" = roteiro, bíblia e shots, "editor" = montagem).
 * Um modelo salvo que não está mais na lista de texto (ex.: o Gemini Omni, que gera vídeo) volta para o automático;
 * "replaced" diz qual foi trocado, para a tela avisar. "auto" é o que o automático escolheria em cada papel.
 */
export function resolveRoles(models, s) {
  const p = picks(models)
  const preset = PRESETS[s.directorPreset] ?? PRESETS.balanced
  const usable = (id) => !models.length || models.some((m) => m.id === id)
  const replaced = {}
  const choose = (role, saved, auto) => {
    if (!saved) return auto
    if (usable(saved)) return saved
    replaced[role] = saved
    return auto
  }
  const smart = choose('smart', s.directorSmart, p[preset.smart])
  const fast = choose('fast', s.directorFast, p[preset.fast])
  const editor = choose('editor', s.editorModel, smart)
  return { fast, smart, editor, auto: { fast: p[preset.fast], smart: p[preset.smart], editor: smart }, replaced }
}

const FAMS = [
  { key: 'opus', re: /^anthropic\/claude.*opus/, tag: 'Top', note: 'Máxima qualidade' },
  { key: 'sonnet', re: /^anthropic\/claude.*sonnet/, tag: 'Top', note: 'Muito bom e equilibrado' },
  { key: 'haiku', re: /^anthropic\/claude.*haiku/, tag: 'Barato', note: 'Rápido e barato' },
  { key: 'gem-pro', re: /^google\/gemini.*pro/, tag: 'Top', note: 'Muito forte, janela enorme' },
  { key: 'gem-flash', re: /^google\/gemini.*flash/, not: /lite|thinking|exp/, tag: 'Barato', note: 'Rápido e barato' },
  { key: 'gpt', re: /^openai\/gpt-\d+(\.\d+)?$/, tag: 'Top', note: 'Flagship da OpenAI' },
  { key: 'grok', re: /^x-ai\/grok-\d+(\.\d+)?$/, tag: 'Top', note: 'Flagship da xAI' },
  { key: 'deepseek', re: /^deepseek\/deepseek-(chat|r1|v)/, tag: 'Barato', note: 'Muito barato' },
]

/** Seleção curada (o mais novo de cada família) com selos; "all" continua disponível para busca. */
export function describeText(models) {
  const now = Date.now() / 1000
  const chosen = []
  for (const f of FAMS) {
    const m = models.filter((x) => f.re.test(x.id) && !MEDIA_ID.test(x.id) && !(f.not && f.not.test(x.id))).sort((a, b) => b.created - a.created)[0]
    if (m) chosen.push({ ...m, family: f.key, badges: [f.tag], note: f.note })
  }
  const newest = [...chosen].sort((a, b) => b.created - a.created)[0]
  for (const c of chosen) if ((c.created && now - c.created < 60 * 86400) || c === newest) c.badges.push('Novo')
  return chosen
}
