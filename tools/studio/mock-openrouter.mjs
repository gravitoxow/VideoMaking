// Servidor de mentira que imita a OpenRouter (texto, imagem e vídeo) para testar o Estúdio sem gastar nada.
//   node tools/studio/mock-openrouter.mjs            (porta 4010)
// e rode o app com:  OPENROUTER_BASE_URL=http://127.0.0.1:4010 OPENROUTER_API_KEY=teste VM_POLL_MS=500 npm run dev
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { run } from './edit.mjs'

const dir = mkdtempSync(join(tmpdir(), 'vm-mock-'))
const png = join(dir, 'img.png')
await run(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=1', '-frames:v', '1', png])
const PNG64 = readFileSync(png).toString('base64')
const colors = ['red', 'blue', 'green', 'orange', 'purple', 'teal']
let jobN = 0
const jobs = new Map()

// MOCK_FAIL_JOB=2 faz o 2º vídeo falhar no provedor (para testar o "Refazer").
const FAIL_JOB = Number(process.env.MOCK_FAIL_JOB) || 0
// MOCK_STUCK_JOB=1 deixa o 1º vídeo "gerando" para sempre (para testar o "Descartar" do nó).
const STUCK_JOB = Number(process.env.MOCK_STUCK_JOB) || 0

/** Clipe com a duração pedida, movimento e som (para a montagem, o último quadro e as emendas serem testáveis). */
async function makeClip(n, seconds = 3) {
  const d = Math.max(1, Math.min(45, Number(seconds) || 3))
  const f = join(dir, `clip${n}-${d}.mp4`)
  await run(['-f', 'lavfi', '-i', `color=c=${colors[n % colors.length]}:s=640x360:d=${d}:r=24`, '-f', 'lavfi', '-i', `sine=frequency=${220 + n * 110}:d=${d}`, '-vf', `drawbox=x='mod(t*120+${n * 40},560)':y=140:w=80:h=80:color=white:t=fill`, '-shortest', '-pix_fmt', 'yuv420p', f])
  return readFileSync(f)
}

/** Som de teste: mp3 (trilha) ou PCM cru (voz), como os modelos de verdade devolvem. */
async function tone(format, seconds) {
  const f = join(dir, `tom-${format}-${Math.round(seconds * 10)}`)
  await run(['-f', 'lavfi', '-i', `sine=frequency=${format === 'mp3' ? 180 : 320}:duration=${seconds}`, '-ac', '1', '-ar', format === 'mp3' ? '48000' : '24000', '-f', format, f])
  return readFileSync(f)
}
// MOCK_BAD_SHOT=2 faz o supervisor reprovar a 2ª avaliação.
const BAD_SHOT = Number(process.env.MOCK_BAD_SHOT) || 0
// MOCK_CATALOG=tests/fixtures/openrouter-video-models.json serve o catálogo real de 21/12/2026 no lugar do resumido.
const CATALOG = process.env.MOCK_CATALOG ? readFileSync(process.env.MOCK_CATALOG, 'utf8') : null
const RANKING = ['alibaba/wan-3.0', 'google/veo-3.1-lite', 'x-ai/grok-imagine-video-1.5-lite', 'meta/muse-video-2', 'alibaba/happywan', 'heygen/heygen-video-1', 'google/gemini-omni-1.2-flash', 'bytedance/seedance-2.5']
let superN = 0
let reviewN = 0

const IDEAS = { ideas: [{ title: 'A Última Luz', logline: 'Um robô guarda a última lâmpada acesa de uma cidade vazia.', why: 'Um personagem, closes, cenário simples.' }, { title: 'Maré', logline: 'Uma pescadora ouve o mar chamar seu nome.', why: 'Poucos elementos.' }, { title: 'Carta', logline: 'Um carteiro entrega a mesma carta todo dia.', why: 'Ação simples e emotiva.' }] }
const BIBLE = { style: { look: 'Cinematic 35mm, warm tungsten light, soft grain, muted teal-orange palette', negative: 'Avoid: subtitles, text, watermarks, extra fingers' }, refs: [
  { code: 'BOLT', kind: 'character', name: 'Bolt', description: 'Robô zelador, gentil.', lock: 'A small rusty maintenance robot with round glass eyes and a yellow antenna', voice: 'warm, slightly raspy old male voice, slow', voiceName: 'Algenib', imagePrompt: 'A small rusty maintenance robot with round glass eyes, yellow antenna' },
  { code: 'RUA', kind: 'location', name: 'Rua vazia', description: 'Rua deserta à noite.', lock: 'An empty rainy street at night with one working street lamp', imagePrompt: 'Empty rainy street at night, one working street lamp' } ] }
const shot = (t, mode, dur, extra = {}) => ({ title: t, summary: `Resumo de ${t}`, scene: 'Rua à noite', duration: dur, refs: ['BOLT', 'RUA'], frameMode: mode, startImage: mode === 'start_image' ? { prompt: 'Bolt under the lamp, wide', refs: ['BOLT', 'RUA'] } : undefined, continuityNote: 'Mesma cena.', prompt: `Cinematic night short, melancholic. The robot [[BOLT]] in the street [[RUA]]. Block "${t}". Shot 1 [0-${Math.round(dur / 2)}s] Close on the robot polishing the lamp glass, slow push in, 50mm. Shot 2 [${Math.round(dur / 2)}-${dur}s] It looks up at the flickering light, static camera. No dialogue. Avoid: text.`, audio: true, size: 'medium', camera: 'slow push in, 50mm', sound: 'steady rain, faint electric hum', endState: 'Bolt stands under the lamp, facing right', dialogue: '', narration: '', postNotes: 'Trilha suave.', ...extra })
const SHOTS = { shots: [shot('Abertura', 'start_image', 10, { size: 'wide' }), shot('Olhar', 'prev_last', 8), shot('Luz', 'prev_last', 12, { size: 'close', dialogue: 'BOLT: Ainda não. Só mais uma noite.' })], notes: 'ok', more: false }
const PUBLISH = { youtubeTitle: 'A Última Luz | Curta feito com IA', description: 'Um robô e a última lâmpada.\nFeito com IA.', tags: ['curta', 'ia'], hashtags: '#curta #ia', thumbPrompt: 'Robot under a lamp, dramatic', thumbText: 'A ÚLTIMA LUZ', thumbRefs: ['BOLT'], trailerPlan: [{ shot: 1, from: 0, to: 2 }, { shot: 2, from: 0.5, to: 2.5 }, { shot: 3, from: 0, to: 2 }], pinnedComment: 'Gostou?' }

export const mock = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const body = await new Promise((r) => {
    let s = ''
    req.on('data', (c) => (s += c))
    req.on('end', () => r(s ? JSON.parse(s) : {}))
  })
  const j = (o, st = 200) => {
    res.statusCode = st
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(o))
  }
  if(process.env.VM_MOCK_QUIET!=='1') console.log(req.method,url.pathname,body.model??'')
  if (url.pathname.endsWith('/models') && !url.pathname.includes('videos')) return j({ data: [{ id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', created: 2, pricing: { prompt: '0.000015', completion: '0.000075' }, architecture: { output_modalities: ['text'] } }, { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', created: 1, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { output_modalities: ['text'] } }, { id: 'google/gemini-3-flash', name: 'Gemini 3 Flash', created: 3, pricing: { prompt: '0.0000003', completion: '0.0000025' }, architecture: { input_modalities:['text','image'], output_modalities: ['text'] } }, { id: 'google/gemini-3-flash-image', name: 'Gemini image', created: 4, pricing: {}, architecture: { input_modalities:['text','image'], output_modalities: ['text', 'image'] } },
   { id: 'test/seedream', name:'Seedream mock',created: 6,pricing:{},architecture:{input_modalities:['text','image'],output_modalities:['image']} },
   { id: 'test/muse',name:'Muse mock',created: 5,pricing:{},architecture:{input_modalities:['text'],output_modalities:['image']} }] })
  if (url.pathname.endsWith('/credits')) return j({ error: { message: 'chave sem permissão' } }, 403)
  if (url.pathname.endsWith('/key')) return j({ data: { limit_remaining: Number(process.env.MOCK_BALANCE) || 25, usage: 0 } })
  if (url.pathname.endsWith('/generation')) return j({ data: { total_cost: 0.004 } })
  if (url.pathname.endsWith('/audio/speech')) {
    res.setHeader('Content-Type', 'audio/pcm;rate=24000')
    res.setHeader('X-Generation-Id', 'gen-voz')
    return res.end(await tone('s16le', Math.min(30, Math.max(3, String(body.input).length / 14))))
  }
  if (url.pathname === '/rankings/video') {
    res.setHeader('Content-Type', 'text/html')
    const list = { '@type': 'ItemList', itemListElement: RANKING.map((id, i) => ({ '@type': 'ListItem', position: i + 1, item: `https://openrouter.ai/${id}` })) }
    return res.end(`<html><script type="application/ld+json">${JSON.stringify(list)}</script></html>`)
  }
  if (url.pathname.endsWith('/videos/models')) {
    if (CATALOG) {
      res.setHeader('Content-Type', 'application/json')
      return res.end(CATALOG)
    }
    const now = Math.floor(Date.now() / 1000)
    return j({ data: [
      { id: 'alibaba/happywan', name: 'Alibaba: HappyWan', created: now - 4 * 86400, supported_resolutions: ['480p', '720p', '1080p'], supported_aspect_ratios: ['16:9', '9:16'], supported_frame_images: ['first_frame', 'last_frame'], generate_audio: true, supported_durations: [5, 10, 15], input_modalities: [{ type: 'image', max_count: 50 }, { type: 'audio', max_count: 10 }], pricing_skus: { video_tokens_480p_per_second: '0.05', video_tokens_720p_per_second: '0.10', video_tokens_1080p_per_second: '0.20' } },
      { id: 'google/veo-4', name: 'Google: Veo 4', created: now - 20 * 86400, supported_resolutions: ['720p', '1080p'], supported_aspect_ratios: ['16:9', '9:16'], supported_frame_images: ['first_frame'], generate_audio: true, supported_durations: [4, 6, 8], input_modalities: [{ type: 'image', max_count: 3 }], pricing_skus: { per_second_720p: '0.40', per_second_1080p: '0.60' } },
      { id: 'alibaba/happywan-prime', name: 'Alibaba: HappyWan Prime', description: 'HappyWan Prime is the fast version of [HappyWan](https://openrouter.ai/alibaba/happywan) from **Alibaba**. It has the same capabilities and finishes **much** faster, with a very long description to test clamping of the card text.', created: now - 3 * 86400, supported_resolutions: ['480p', '720p', '1080p'], supported_aspect_ratios: ['16:9'], supported_frame_images: ['first_frame'], generate_audio: true, supported_durations: Array.from({ length: 44 }, (_, i) => i + 2), input_modalities: [{ type: 'image', supported_inputs: { role: { values: ['first_frame'] } } }], pricing_skus: { per_second_480p: '0.041' } },
      { id: 'bytedance/seedance-2.5-flash', name: 'ByteDance: Seedance 2.5 Flash', created: now - 2 * 86400, supported_resolutions: ['480p', '720p'], supported_aspect_ratios: ['16:9'], supported_frame_images: ['first_frame'], generate_audio: true, supported_durations: [4, 8, 12], input_modalities: [{ type: 'image' }], pricing_skus: { video_tokens: '0.0000024' } },
      { id: 'acme/clip-lite', name: 'Acme: Clip Lite', created: now - 200 * 86400, supported_resolutions: ['480p'], supported_aspect_ratios: ['16:9'], supported_frame_images: [], generate_audio: false, supported_durations: [5], input_modalities: [], pricing_skus: { per_second: '0.02' } },
    ] })
  }
  if (url.pathname.endsWith('/chat/completions')) {
    if (body.modalities?.includes('audio')) {
      res.setHeader('Content-Type', 'text/event-stream')
      const b64 = (await tone('mp3', 40)).toString('base64')
      const cut = Math.ceil(b64.length / 8) * 4
      for (const data of [b64.slice(0, cut), b64.slice(cut)]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { audio: { data } } }] })}\n\n`)
      res.write(`data: ${JSON.stringify({ choices: [], usage: { cost: 0.1 } })}\n\n`)
      return res.end('data: [DONE]\n\n')
    }
    if (body.modalities) return j({ choices: [{ message: { content: '', images: [{ image_url: { url: `data:image/png;base64,${PNG64}` } }] } }], usage: { cost: 0.039 } })
    const sys = body.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n')
    const pick = (re) => re.test(sys)
    let out
    if (pick(/senior film director/)) out = 'Tripod at knee height, 35mm, everything in focus. Grey morning light from the sea. A heavy wave breaks close and shakes the camera. Regular speed, no slow motion.'
    else if (pick(/Priorize ajustes sem regenerar/)) out=JSON.stringify({reply:'Avaliação simulada. Confira a luz.',prompt:''})
    else if (pick(/propor 3 ideias/)) out = JSON.stringify(IDEAS)
    else if (pick(/título \+ logline/)) out = JSON.stringify({ title: 'A Última Luz', logline: 'Um robô guarda a última lâmpada.', premise: 'Premissa.', story: { protagonist: 'Bolt, robô zelador', want: 'manter a lâmpada acesa', flaw: 'não aceita que acabou', obstacle: 'a energia está no fim', stakes: 'ficar sozinho no escuro', turn: 'alguém responde ao sinal', climax: 'dar a própria bateria', ending: 'a rua inteira acende', finalImage: 'a lâmpada refletida no vidro', theme: 'cuidado', motif: 'a luz', beats: [{ what: 'Bolt limpa a lâmpada', seconds: 10 }, { what: 'A luz falha', seconds: 8 }, { what: 'Ele decide', seconds: 12 }] }, tone: 'melancólico', suggestedSeconds: 30, warnings: [] })
    else if (pick(/BÍBLIA de personagens/)) out = JSON.stringify(BIBLE)
    else if (pick(/montar a SHOT LIST/)) {
      // filmes longos: devolve em lotes (como o Diretor de verdade), para testar o "more"
      const target = Number(sys.match(/duração-alvo: ~(\d+)s/)?.[1]) || 30
      const have = Number(sys.match(/continuando do bloco (\d+)/)?.[1] ?? 1) - 1
      if (target <= 40) out = JSON.stringify(SHOTS)
      else {
        const total = Math.ceil(target / 10)
        const n = Math.min(4, total - have)
        const list = Array.from({ length: n }, (_, k) => shot(`Bloco ${have + k + 1}`, have + k === 0 || (have + k) % 3 === 0 ? 'start_image' : 'prev_last', 10))
        out = JSON.stringify({ shots: list, notes: 'lote', more: have + n < total })
      }
    }
    else if (pick(/consultar a sequência inteira/)) out=JSON.stringify({reply:'Ajustei a sequência.',changes:[{n:2,patch:{summary:'A luz muda.'}}]})
    else if (pick(/auditar a shot list/)) out = JSON.stringify({ ok: false, issues: [{ shot: 3, severity: 'media', problem: 'Três blocos encadeados.', fix: 'Reancorar com start_image.' }], summary: 'Quase lá.' })
    else if (pick(/você agora é o EDITOR/)) out = JSON.stringify({ clips: [{ shot: 1, from: 0, to: null, transition: 'cut' }, { shot: 2, from: 0, to: null, transition: 'cut' }, { shot: 3, from: 0, to: null, transition: 'fade', transitionSec: 0.5 }], titleCard: { text: 'A Última Luz', sub: 'um curta feito com IA', seconds: 2 }, endCard: { text: 'Fim', sub: '', seconds: 2 }, fade: 0.5, music: { mood: 'piano suave', volume: 0.2 }, notes: 'Cortes secos na continuidade.' })
    else if (pick(/pacote de lançamento/)) out = '```json\n' + JSON.stringify(PUBLISH) + '\n```'
    else if (pick(/supervisor visual de um curta/)) out = JSON.stringify(++superN === BAD_SHOT ? { score: 3, issues: [{ what: 'A antena mudou de cor.', severity: 'alta' }], fix: 'Keep the antenna yellow.' } : { score: 9, issues: [], fix: '' })
    else if (pick(/script doctor/)) out = JSON.stringify({ scores: ++reviewN === 1 && process.env.MOCK_WEAK_SCRIPT === '1' ? { hook: 5, conflict: 6, turn: 6, ending: 6, dialogue: 7, feasibility: 8 } : { hook: 8, conflict: 8, turn: 8, ending: 9, dialogue: 8, feasibility: 9 }, strengths: ['Imagem central forte.'], mustFix: ['Cena 1: comece com a luz falhando.'], verdict: 'Bom roteiro.' })
    else out = 'TÍTULO\n\nCENA 1 — RUA — NOITE\nBolt olha para a lâmpada.\n'
    return j({ choices: [{ message: { content: out } }], usage: { cost: 0.01 } })
  }
  if (url.pathname.endsWith('/videos') && req.method === 'POST') {
    const id = `job${++jobN}`
    jobs.set(id, { polls: 0, n: jobN, duration: body.duration, fail: jobN === FAIL_JOB, stuck: jobN === STUCK_JOB })
    return j({ id, status: 'pending', polling_url: `/videos/${id}` })
  }
  const m = url.pathname.match(/\/videos\/([^/]+)(\/content)?$/)
  if (m) {
    const job = jobs.get(m[1])
    if (!job) return j({ error: { message: 'not found' } }, 404)
    if (m[2]) {
      const buf = await makeClip(job.n, job.duration)
      res.setHeader('Content-Type', 'video/mp4')
      return res.end(buf)
    }
    job.polls++
    if (job.stuck) return j({ id: m[1], status: 'in_progress', progress: 10 })
    if (job.polls >= 2 && job.fail) return j({ id: m[1], status: 'failed', error: { message: 'mock: o provedor recusou este vídeo' } })
    return j(job.polls < 2 ? { id: m[1], status: 'in_progress', progress: 40 } : { id: m[1], status: 'completed', urls: ['x'], usage: { cost: Math.round(0.05 * (job.duration || 10) * 100) / 100 } })
  }
  j({ error: { message: 'mock: rota desconhecida' } }, 404)
})
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  mock.listen(4010,'127.0.0.1',()=>console.log('mock OpenRouter em http://127.0.0.1:4010'))
}
