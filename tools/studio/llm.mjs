// Chamadas de texto (o "Diretor") pela OpenRouter, com a mesma chave do app.
import { config, paymentHint } from '../lib/core.mjs'
import { reserve, commitReservation, settleSpend, markReservationUncertain, releaseReservation } from '../lib/spend.mjs'

export async function chat({ model, system, user, messages, temperature = 0.8, maxTokens = 6000, planning=false, billing, images = 0 }) {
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
        ...(cache.data.find((m) => m.id === model)?.reasoning ? { reasoning: planning && /^deepseek\//i.test(model) ? {enabled:false} : { effort: 'low' } } : {}),
        messages: msgs,
        temperature,
        max_tokens: maxTokens,
        usage: { include: true },
      }),
    })
    if (!res.ok) {
      if (res.status >= 500) throw new Error('Falha do provedor')
      releaseReservation(key)
      throw new Error(
        'Diretor (' +
          model +
          '): HTTP ' +
          res.status +
          '. ' +
          (paymentHint(res.status, (await res.json().catch(() => null))?.error?.metadata?.limit_source) ?? (res.status === 429 ? 'Limite de requisições atingido. Aguarde antes de retomar.' : 'Confira o modelo, o saldo e a chave.')),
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
  return completion(j, model, cost, planning)
}

export function completion(j, model, cost, planning=false) {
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
  if (j?.error || c?.error || finish.includes('error'))
    fail('falha do provedor ' + (j?.error?.code ?? c?.error?.code ?? '') + '. Confira a atividade antes de retomar.')
  if (c?.message?.refusal || /filter|safety|refusal|blocked/.test(finish)) fail('resposta bloqueada pelo provedor. Revise o conteúdo do roteiro.')
  if (/length|max_tokens|max_output_tokens/.test(finish)){
    if(planning && text && completeShots(text).length)return {text,cost,truncated:true}
    const thinking=Number(j?.usage?.completion_tokens_details?.reasoning_tokens)||0
    throw Object.assign(new Error('Diretor ('+model+'): limite de tokens atingido.'+(thinking?' '+thinking+' tokens usados em raciocínio.':'')+(planning?' Nenhum plano completo. A próxima tentativa pedirá um plano.':' Reduza o pedido.')),{cost,limit:true})
  }
  if (!text)
    fail(
      c?.message?.reasoning || j?.usage?.completion_tokens_details?.reasoning_tokens
        ? 'o modelo consumiu tokens em raciocínio sem entregar o resultado. Experimente outro modelo.'
        : 'resposta vazia do provedor. Nenhum reenvio automático. Para planos, edite manualmente ou retome com outro modelo.',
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

// Aproveite somente objetos inteiros da lista inicial. Nunca complete strings
// nem invente campos quando o provedor interromper o JSON.
export function completeShots(text) {
  const match = text.trim().replace(/^```(?:json)?\s*/i,'').match(/^(?:\{\s*"shots"\s*:\s*)?\[([\s\S]*)$/)
  if(!match)return []
  const shots=[]
  let source=match[1].trimStart()
  while(source.startsWith('{') && shots.length<12){
    let depth=0, quoted=false, escaped=false, end=-1
    for(let i=0;i<source.length;i++){
      const c=source[i]
      if(escaped){escaped=false;continue}
      if(quoted && c==='\\'){escaped=true;continue}
      if(c==='"')quoted=!quoted
      if(quoted)continue
      if(c==='{')depth++
      if(c==='}' && --depth===0){end=i;break}
    }
    if(end<0)break
    try{
      const item=JSON.parse(source.slice(0,end+1))
      if(typeof item.prompt!=='string'||!item.prompt.trim()||!(Number(item.duration)>0))break
      shots.push(item)
    }catch{break}
    source=source.slice(end+1).trimStart()
    if(!source.startsWith(','))break
    source=source.slice(1).trimStart()
  }
  return shots
}

// Uma única tentativa. Nunca pagar novamente para reparar JSON.
export async function chatJson(opts) {
  const r = await chat(opts)
  if(r.truncated)return {cost:r.cost,data:{shots:completeShots(r.text),more:true,notes:"Resposta cortada. Planos completos recuperados. Continue para pedir o próximo trecho."}}
  try {
    return { data: parseJson(r.text), cost: r.cost }
  } catch {
    throw new Error('JSON inválido do Diretor. Nenhuma tentativa extra foi cobrada automaticamente. Retome ou edite os planos manualmente.')
  }
}

let images = []
export async function refreshImages() {
  const c=config()
  const res=await fetch(c.baseUrl+'/models?output_modalities=image',{signal:AbortSignal.timeout(12000),headers:c.apiKey?{Authorization:'Bearer '+c.apiKey}:{}})
  if(!res.ok) throw new Error('Catálogo de imagens indisponível')
  const next=imageOptions((await res.json()).data ?? [])
  if(!next.length) throw new Error('Catálogo de imagens vazio')
  images=next
  return images
}
export const imageCatalog = () => images
export function imageOptions(rows) {
  return rows.filter(m=>m.id && m.architecture?.output_modalities?.includes('image')).map(m=>({
    id:m.id, name:m.name || m.id, created:m.created || 0,
    references:m.architecture.input_modalities?.includes('image') ?? false,
    text:m.architecture.output_modalities.includes('text')
  })).sort((a,b)=>b.created-a.created)
}

let cache = { at: 0, data: [] }

export async function listTextModels(force = false) {
  if (!force && Date.now() - cache.at < 10 * 60_000 && cache.data.length) return cache.data
  const c = config()
  const res = await fetch(`${c.baseUrl}/models`, { headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {} })
  if (!res.ok) throw new Error(`Falha ao listar modelos (${res.status})`)
  const j = await res.json()
  if (!images.length) images = imageOptions(j.data ?? [])
  const data = (j.data ?? [])
    .filter((m) => (m.architecture?.output_modalities ?? ['text']).includes('text'))
    .map((m) => ({
      id: m.id,
      name: m.name,
      priced: ['prompt', 'completion'].every((k) => m.pricing?.[k] != null && Number.isFinite(Number(m.pricing[k])) && Number(m.pricing[k]) >= 0),
      vision: m.architecture?.input_modalities?.includes('image'),
      outputLimit: Number(m.top_provider?.max_completion_tokens)||null,
      reasoning: m.supported_parameters?.includes('reasoning'),
      created: m.created ?? 0,
      promptPrice: Number(m.pricing?.prompt ?? 0) * 1e6,
      completionPrice: Number(m.pricing?.completion ?? 0) * 1e6,
    }))
  cache = { at: Date.now(), data }
  return data
}

const newest = (models, re, not) => models.filter((m) => re.test(m.id) && !(not && not.test(m.id))).sort((a, b) => b.created - a.created)[0]?.id

/** Sugestões automáticas: o Gemini Flash, o Sonnet e o Opus mais novos da OpenRouter. */
export function picks(models) {
  const flash =
    newest(models, /^google\/gemini.*flash/, /image|lite|tts|live|audio|thinking|exp/) ||
    newest(models, /^google\/gemini/, /image|tts|live|audio/) ||
    'openrouter/auto'
  const sonnet = newest(models, /^anthropic\/claude.*sonnet/) || newest(models, /^anthropic\/claude/, /haiku/) || flash
  const opus = newest(models, /^anthropic\/claude.*opus/) || sonnet
  return { flash, sonnet, opus }
}

export const PRESETS = {
  balanced: { fast: 'flash', smart: 'sonnet' },
  max: { fast: 'flash', smart: 'opus' },
}

/** Modelo de cada papel ("fast" = ideias/revisões, "smart" = roteiro final, bíblia e shots). */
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
