// Som do curta: voz dos personagens, narração e trilha, tudo pela OpenRouter e dentro do mesmo controle de gastos
// das imagens (reserva antes de enviar, custo real quando a API informa, nenhum reenvio automático).
import { apiError, config } from '../lib/core.mjs'
import { commitReservation, markReservationUncertain, releaseReservation, reserve, settleSpend } from '../lib/spend.mjs'
import { addSpend, patchProject } from './project.mjs'

/** Vozes prontas do Gemini TTS, com uma pista para o Diretor escalar cada personagem. */
export const VOICES = [
  { id: 'Kore', hint: 'mulher, firme' },
  { id: 'Aoede', hint: 'mulher, leve' },
  { id: 'Leda', hint: 'mulher jovem' },
  { id: 'Gacrux', hint: 'mulher madura' },
  { id: 'Achernar', hint: 'mulher, suave' },
  { id: 'Sulafat', hint: 'mulher, calorosa' },
  { id: 'Charon', hint: 'homem, grave e calmo' },
  { id: 'Orus', hint: 'homem, firme' },
  { id: 'Puck', hint: 'homem, animado' },
  { id: 'Fenrir', hint: 'homem, intenso' },
  { id: 'Algenib', hint: 'homem, rouco' },
  { id: 'Enceladus', hint: 'homem, sussurrado' },
]
export const voiceId = (v, fallback = 'Kore') => VOICES.find((x) => x.id.toLowerCase() === String(v ?? '').toLowerCase())?.id ?? fallback

const LANG_NAME = { 'pt-BR': 'Brazilian Portuguese', en: 'English', es: 'Spanish' }
export const langName = (l) => LANG_NAME[l] ?? ''

/** PCM 16-bit mono/estéreo -> WAV (o Gemini TTS só devolve PCM cru). */
export function wavFrom(pcm, rate = 24000, channels = 1) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + pcm.length, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * channels * 2, 28)
  h.writeUInt16LE(channels * 2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

/** Descobre o formato pelos primeiros bytes. Sem cabeçalho conhecido = PCM cru. */
export function audioExt(buf) {
  const head = buf.subarray(0, 4).toString('latin1')
  if (head === 'RIFF') return 'wav'
  if (head === 'OggS') return 'ogg'
  if (head.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3'
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a'
  return null
}

const post = (path, body, timeout) => {
  const c = config()
  if (!c.apiKey) throw Object.assign(new Error('Chave da OpenRouter não configurada.'), { rejected: true })
  return fetch(`${c.baseUrl}${path}`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'VideoMaking Studio' },
    body: JSON.stringify(body),
  })
}

/** Custo real de uma geração (consulta grátis). A OpenRouter pode demorar a publicar; sem resposta fica a estimativa. */
async function realCost(generationId) {
  if (!generationId) return null
  const c = config()
  for (const wait of [300, 1500]) {
    await new Promise((r) => setTimeout(r, wait))
    try {
      const res = await fetch(`${c.baseUrl}/generation?id=${encodeURIComponent(generationId)}`, { headers: { Authorization: `Bearer ${c.apiKey}` }, signal: AbortSignal.timeout(6000) })
      const cost = res.ok ? (await res.json())?.data?.total_cost : null
      if (Number.isFinite(cost)) return cost
    } catch {
      /* fica a estimativa */
    }
  }
  return null
}

/** Um envio pago de áudio: reserva, envia uma vez, confirma. send() devolve { buffer, ext, cost }. */
async function paid({ projectId, usd, model, label, stage }, send) {
  const key = reserve({ usd, model, source: 'studio-audio' })
  let out
  try {
    out = await send()
  } catch (error) {
    if (error.rejected) releaseReservation(key)
    else {
      markReservationUncertain(key, 'Áudio sem confirmação')
      patchProject(projectId, (q) => addSpend(q, 'audio', usd, `${label} (reserva estimada)`, { key, model, stage, estimated: true }))
    }
    throw error
  }
  const known = Number.isFinite(out.cost) && out.cost >= 0
  commitReservation(key, key)
  if (known) settleSpend(key, out.cost)
  patchProject(projectId, (q) => addSpend(q, 'audio', known ? out.cost : usd, label, { key, model, stage, estimated: !known }))
  return out
}

const rejected = async (res, where) => Object.assign(await apiError(res, where), { rejected: res.status < 500 })

/** Fala com voz sintética. instructions = como interpretar (idade, ritmo, emoção). */
export function speak({ projectId, text, voice, instructions = '', settings, label, stage = 'narration' }) {
  const model = settings.voiceModel
  const pcm = /gemini|heygen/i.test(model) // estes só devolvem PCM; os outros, MP3
  return paid({ projectId, usd: settings.voiceCostUsd, model, label, stage }, async () => {
    const res = await post('/audio/speech', { model, input: text, voice, response_format: pcm ? 'pcm' : 'mp3', ...(instructions ? { instructions } : {}) }, 120_000)
    if (!res.ok) throw await rejected(res, 'OpenRouter (voz)')
    const raw = Buffer.from(await res.arrayBuffer())
    if (raw.length < 1000) throw new Error('O modelo de voz devolveu um áudio vazio.')
    const ext = audioExt(raw)
    const rate = Number(res.headers.get('content-type')?.match(/rate=(\d+)/)?.[1]) || 24000
    return { buffer: ext ? raw : wavFrom(raw, rate), ext: ext ?? 'wav', cost: await realCost(res.headers.get('x-generation-id')) }
  })
}

/**
 * Trilha instrumental. A OpenRouter entrega áudio de chat em pedaços (SSE) e não documenta o formato exato do Lyria,
 * por isso a leitura aceita SSE ou JSON, em delta ou message, e descobre o formato pelos bytes.
 */
export function composeMusic({ projectId, prompt, settings, label = 'Trilha original' }) {
  const model = settings.musicModel
  return paid({ projectId, usd: settings.musicCostUsd, model, label, stage: 'music' }, async () => {
    const res = await post('/chat/completions', { model, messages: [{ role: 'user', content: prompt }], modalities: ['text', 'audio'], audio: { format: 'mp3' }, stream: true, usage: { include: true } }, 300_000)
    if (!res.ok) throw await rejected(res, 'OpenRouter (música)')
    const { audio, cost, error } = parseAudio(await res.text())
    if (!audio.length) throw new Error(`O modelo de música não devolveu áudio${error ? `: ${error}` : ''}. Você pode enviar uma trilha sua.`)
    const ext = audioExt(audio)
    return { buffer: ext ? audio : wavFrom(audio, 48000, 2), ext: ext ?? 'wav', cost }
  })
}

export function parseAudio(body) {
  const events = []
  const add = (t) => {
    try {
      events.push(JSON.parse(t))
    } catch {
      /* comentário ou [DONE] */
    }
  }
  if (/^\s*\{/.test(body)) add(body)
  else for (const line of body.split('\n')) if (line.startsWith('data:')) add(line.slice(5).trim())
  const chunks = []
  let cost = null
  let error = ''
  for (const e of events) {
    if (Number.isFinite(e.usage?.cost)) cost = e.usage.cost
    if (e.error?.message) error = String(e.error.message).slice(0, 200)
    const c = e.choices?.[0]
    const a = c?.delta?.audio ?? c?.message?.audio
    for (const x of Array.isArray(a) ? a : [a]) {
      const data = typeof x === 'string' ? x : (x?.data ?? '')
      if (data) chunks.push(data.replace(/^data:[^,]+,/, ''))
    }
  }
  // pedaços podem ser base64 completos (com '=' no meio) ou um base64 único fatiado em qualquer ponto
  const whole = chunks.every((x) => x.length % 4 === 0)
  const audio = whole ? Buffer.concat(chunks.map((x) => Buffer.from(x, 'base64'))) : Buffer.from(chunks.join(''), 'base64')
  return { audio, cost, error }
}

/** Pedido de trilha a partir do filme: clima do editor, duração e curva da história. */
export function musicPrompt(p, seconds) {
  const s = p.sound ?? {}
  const st = p.story ?? {}
  const shape = (st.beats ?? []).map((b) => b.what).join(' / ').slice(0, 600)
  return [
    s.musicPrompt?.trim() || `Original instrumental film score. Mood: ${p.editPlan?.music?.mood || p.idea.tone || 'cinematic, intimate'}.`,
    `Length: about ${Math.round(seconds)} seconds, with a clear beginning, build and resolved ending.`,
    'Instrumental only. No vocals, no lyrics, no speech.',
    shape && `Follow this emotional arc: ${shape}.`,
    'Underscore for a short film: leave space for dialogue, avoid busy melodies and sudden loud hits.',
  ]
    .filter(Boolean)
    .join('\n')
}

const SAMPLE = {
  'pt-BR': 'Eu andei por essa rua tantas vezes que conheço cada pedra. Mesmo assim, hoje ela me parece um lugar novo.',
  en: 'I have walked this street so many times that I know every stone. And still, today it feels like a new place.',
  es: 'He caminado por esta calle tantas veces que conozco cada piedra. Aun así, hoy me parece un lugar nuevo.',
}
/** Frase neutra de ~7 s: longa o bastante para o modelo de vídeo aprender o timbre. */
export const sampleText = (lang) => SAMPLE[lang] ?? SAMPLE['pt-BR']
