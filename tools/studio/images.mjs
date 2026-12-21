import { refreshImages, imageCatalog } from './llm.mjs'
// Geração de imagens de referência / quadros iniciais / thumbnail.
// Dois caminhos: Google AI Studio (chave GEMINI_API_KEY) ou modelos de imagem da OpenRouter (mesma chave dos vídeos).
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { addSpend, patchProject } from './project.mjs'
import { reserve, commitReservation, settleSpend, releaseReservation, markReservationUncertain } from '../lib/spend.mjs'
import { apiError, config } from '../lib/core.mjs'
import { geminiKey } from './settings.mjs'

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }

function loadRef(path) {
  const buf = readFileSync(path)
  return { mime: MIME[extname(path).toLowerCase()] || 'image/png', b64: buf.toString('base64') }
}

function extFor(mime) {
  return mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png'
}

/**
 * @param {{prompt:string, refPaths?:string[], aspect?:string, settings:object}} o
 * @returns {{buffer:Buffer, ext:string, cost:number|null}}
 */
export async function generateImage({ prompt, refPaths = [], aspect = '16:9', settings, projectId, label }) {
  const refs = refPaths.map(loadRef)
  const google = settings.imageProvider === 'gemini'
  if (!(google ? geminiKey() : config().apiKey)) throw new Error('Configure a chave do provedor de imagens.')
  if(!google && !imageCatalog().some(m=>m.id===settings.imageModelOpenrouter)) await refreshImages().catch(()=>{})
  const model = !google && imageCatalog().find(m=>m.id===settings.imageModelOpenrouter)
  if (model && refs.length && !model.references) throw new Error('Este modelo só aceita texto. Escolha um modelo com referências em Imagens.')
  const modelId=google?settings.imageModelGemini:settings.imageModelOpenrouter
  const stage=label.startsWith('Quadro')?'frame':label.startsWith('Thumbnail')?'thumb':'element'
  const key=reserve({usd:settings.imageCostUsd,model:modelId,source:'studio-image'})
  let result
  try {
    result=await (google ? viaGemini(prompt,refs,aspect,settings) : viaOpenRouter(prompt,refs,aspect,settings))
  } catch(error) {
    if(error.rejected) releaseReservation(key)
    else {
      markReservationUncertain(key,'Imagem sem confirmação')
      patchProject(projectId,q=>addSpend(q,'image',settings.imageCostUsd,label+' (reserva estimada)',{key,model:modelId,stage,estimated:true}))
    }
    throw error
  }
  const usd=Number.isFinite(result.cost)&&result.cost>=0 ? result.cost : settings.imageCostUsd
  commitReservation(key,key)
  settleSpend(key,usd)
  patchProject(projectId,q=>addSpend(q,'image',usd,label,{key,model:modelId,stage,estimated:!(Number.isFinite(result.cost)&&result.cost>=0)}))
  return result
}

async function viaGemini(prompt, refs, aspect, s) {
  const key = geminiKey()
  if (!key) throw new Error('Falta a chave do Google AI Studio (GEMINI_API_KEY). Cole nas Configurações do Estúdio ou troque para imagens pela OpenRouter.')
  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta'
  const parts = [{ text: prompt }, ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.b64 } }))]
  const res = await fetch(`${base}/models/${s.imageModelGemini}:generateContent`, {
    signal: AbortSignal.timeout(180000),
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } } }),
  })
  if (!res.ok) throw Object.assign(new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`),{rejected:res.status<500})
  const j = await res.json()
  const out = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData
  if (!out) {
    const why = j.promptFeedback?.blockReason || j.candidates?.[0]?.finishReason || j.candidates?.[0]?.content?.parts?.[0]?.text || 'sem imagem na resposta'
    throw new Error(`Gemini não devolveu imagem (${String(why).slice(0, 200)}). Suavize o prompt e tente de novo.`)
  }
  return { buffer: Buffer.from(out.data, 'base64'), ext: extFor(out.mimeType || 'image/png'), cost: null }
}

async function viaOpenRouter(prompt, refs, aspect, s) {
  const c = config()
  if (!c.apiKey) throw new Error('Chave da OpenRouter não configurada.')
  const content = [{ type: 'text', text: prompt }, ...refs.map((r) => ({ type: 'image_url', image_url: { url: `data:${r.mime};base64,${r.b64}` } }))]
  const res = await fetch(`${c.baseUrl}/chat/completions`, {
    signal: AbortSignal.timeout(180000),
    method: 'POST',
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'VideoMaking Studio' },
    body: JSON.stringify({ model: s.imageModelOpenrouter, messages: [{ role: 'user', content }], modalities: imageCatalog().find(m=>m.id===s.imageModelOpenrouter)?.text === false ? ['image'] : ['image', 'text'], image_config: { aspect_ratio: aspect }, usage: { include: true } }),
  })
  if (!res.ok) throw Object.assign(await apiError(res, 'OpenRouter (imagem)'), { rejected: res.status < 500 })
  const j = await res.json()
  const url = j.choices?.[0]?.message?.images?.[0]?.image_url?.url
  if (!url) throw new Error('O modelo não devolveu imagem. Verifique o modelo de imagem nas configurações do Estúdio ou suavize o prompt.')
  const m = url.match(/^data:([^;]+);base64,(.*)$/s)
  if (m) return { buffer: Buffer.from(m[2], 'base64'), ext: extFor(m[1]), cost: j.usage?.cost ?? null }
  if (!/^https:/i.test(url)) throw new Error('O provedor devolveu um endereço de imagem inseguro. Nada foi baixado.')
  const img = await fetch(url, { signal: AbortSignal.timeout(60000) })
  const mime = img.headers.get('content-type') ?? ''
  if (!img.ok || !mime.startsWith('image/')) throw new Error(`Não consegui baixar a imagem pronta (${img.status}).`)
  return { buffer: Buffer.from(await img.arrayBuffer()), ext: extFor(mime), cost: j.usage?.cost ?? null }
}

export function refPromptFor(r, p) {
  const look = p.style.look ? ` Overall look: ${p.style.look}.` : ''
  const base = r.imagePrompt || `${r.name}. ${r.lock}`
  if (r.kind === 'character')
    return `${r.baseImage?'IDENTITY PRIORITY: Reference image 1 is the only source of facial identity. Reproduce the actual person in all three views. Match eye spacing, face shape, nose, mouth, complexion and distinctive traits. Ignore conflicting face details in the brief. Use text for wardrobe, pose and style only. ':''}${base}${look} Mandatory character sheet overriding any earlier framing instructions: three side-by-side views of the same adult character, full-body front view, full-body side profile and facial close-up. Identical face, hair, outfit and proportions, evenly lit, neutral plain background, no text, no watermark, no other people.${r.baseImage ? ' Keep exactly the same face and identity as the attached photo.' : ''}`
  if (r.kind === 'location') return `${base}${look} Empty establishing view with no people, clear composition, no text, no signs, no watermark.`
  return `${base}${look} Single object, centered, isolated on a neutral plain background, no text, no logos, no watermark.`
}
