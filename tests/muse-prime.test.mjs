// Muse Video 2 (Meta) e HappyWan Prime: preços e parâmetros que a OpenRouter aceita (conferidos em 16/12/2026).
// Nada fala com a OpenRouter de verdade.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

freshDataDir()
const core = await import('../tools/lib/core.mjs')
const vm = await import('../tools/studio/videoModels.mjs')
const { buildVideoPrompt } = await import('../tools/studio/continuity.mjs')
const models = await import('../src/lib/models.ts')

// Trecho real de GET /api/v1/videos/models (16/12/2026)
const MUSE_API = {
  id: 'meta/muse-video-2',
  name: 'Meta: Muse Video 2',
  created: 1797460658,
  description: 'Muse Video 2 is a video generation model from Meta that renders clips with synchronized audio.',
  supported_resolutions: ['720p'],
  supported_aspect_ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  supported_durations: Array.from({ length: 27 }, (_, i) => i + 4),
  supported_frame_images: [],
  supported_tasks: null,
  generate_audio: true,
  seed: false,
  pricing_skus: { video_input_seconds: '0.08', video_output_seconds_720p: '0.08' },
  allowed_passthrough_parameters: [],
  input_modalities: [{ type: 'text' }, { type: 'image' }, { type: 'video' }, { type: 'audio' }],
}
const PRIME_API = {
  id: 'alibaba/happywan-prime',
  name: 'Alibaba: HappyWan Prime',
  supported_resolutions: ['480p', '720p', '1080p'],
  supported_durations: Array.from({ length: 44 }, (_, i) => i + 2),
  supported_frame_images: ['first_frame', 'last_frame'],
  supported_tasks: ['generate', 'edit', 'extend'],
  generate_audio: true,
  seed: true,
  pricing_skus: {
    duration_seconds_480p: '0.068',
    duration_seconds_720p: '0.14',
    duration_seconds_1080p: '0.28',
    input_video_seconds_480p: '0.0408',
    input_video_seconds_720p: '0.084',
    input_video_seconds_1080p: '0.168',
  },
  input_modalities: [{ type: 'text' }, { type: 'image', supported_inputs: { role: { type: 'enum', values: ['first_frame', 'last_frame'] } } }, { type: 'video' }, { type: 'audio' }],
}

test('canvas: HappyWan Prime cobra por resolução (antes era 0,068 fixo e subestimava 720p/1080p)', () => {
  const prime = models.BUILTIN_MODELS.find((m) => m.id === 'alibaba/happywan-prime')
  const usd = (v) => Math.round(v * 100) / 100
  assert.equal(usd(models.estimateCost(prime, '480p', 10)), 0.68)
  assert.equal(usd(models.estimateCost(prime, '720p', 10)), 1.4)
  assert.equal(usd(models.estimateCost(prime, '1080p', 10)), 2.8)
})

test('canvas: Muse Video 2 embutido (720p, 4-30 s, áudio sempre, sem seed, sem quadro inicial, @Image1)', () => {
  const m = models.BUILTIN_MODELS.find((x) => x.id === 'meta/muse-video-2')
  assert.ok(m)
  assert.deepEqual(m.resolutions, ['720p'])
  assert.deepEqual(models.durationBounds(m), { min: 4, max: 30 })
  assert.equal(m.audioAlways, true)
  assert.equal(m.seed, false)
  assert.deepEqual(m.frameImages, [])
  assert.deepEqual(m.references, { image: 20, video: 5, audio: 5 })
  assert.equal(models.citeRef(m, 'image', 1), '@Image1')
  assert.equal(models.citeRef(m, 'video', 2), '@Video2')
  assert.equal(Math.round(models.estimateCost(m, '720p', 10) * 100) / 100, 0.8)
  // edição: 10 s gerados + 30 s de vídeo enviado
  assert.equal(Math.round(models.estimateCost(m, '720p', 10, 30) * 100) / 100, 3.2)
})

test('canvas: Muse sincronizado da API entende o preço novo e não manda seed', () => {
  const base = models.BUILTIN_MODELS.find((x) => x.id === MUSE_API.id)
  const m = models.specFromApi(MUSE_API, base)
  assert.deepEqual(m.pricePerSecond, { '720p': 0.08 })
  assert.deepEqual(m.inputVideoPricePerSecond, { '*': 0.08 })
  assert.equal(m.seed, false)
  assert.equal(m.audioOutput, true)
  assert.equal(m.audioAlways, true)
  assert.equal(m.citation, 'at')
  assert.deepEqual(m.durations, { min: 4, max: 30 }) // lista 4..30 vira controle deslizante
  assert.deepEqual(m.frameImages, [])
  // mesmo sem o modelo embutido como base (versões antigas salvavam assim), os fatos conhecidos voltam
  const old = { ...models.specFromApi(MUSE_API), seed: true, audioAlways: undefined, citation: undefined }
  const fixed = models.withKnownFacts(old)
  assert.equal(fixed.seed, false)
  assert.equal(fixed.audioAlways, true)
  assert.equal(fixed.citation, 'at')
})

test('canvas: HappyWan Prime sincronizado lê preço de saída e de vídeo enviado', () => {
  const m = models.specFromApi(PRIME_API, models.BUILTIN_MODELS.find((x) => x.id === PRIME_API.id))
  assert.deepEqual(m.pricePerSecond, { '480p': 0.068, '720p': 0.14, '1080p': 0.28 })
  assert.deepEqual(m.inputVideoPricePerSecond, { '480p': 0.0408, '720p': 0.084, '1080p': 0.168 })
  assert.equal(m.references.image, 50)
  assert.equal(m.seed, true)
})

test('CLI/Claude/Estúdio: pedido do Muse sem seed e sem generate_audio (a API recusa)', () => {
  const body = core.buildRequest({ model: 'meta/muse-video-2', prompt: 'a cat', duration: 8, resolution: '720p', audio: false, seed: 42 })
  assert.equal(body.model, 'meta/muse-video-2')
  assert.equal('seed' in body, false)
  assert.equal('generate_audio' in body, false)
  const hw = core.buildRequest({ model: 'alibaba/happywan', prompt: 'a cat', audio: false, seed: 42 })
  assert.equal(hw.seed, 42)
  assert.equal(hw.generate_audio, false)
})

test('CLI/Claude: Muse recusa quadro inicial e editar/estender antes de gastar, com o jeito certo', () => {
  assert.throws(() => core.buildRequest({ model: 'meta/muse-video-2', prompt: 'x', firstFrame: 'https://x.test/a.png' }), /@Image1/)
  assert.throws(() => core.buildRequest({ model: 'meta/muse-video-2', prompt: 'x', task: 'edit', previousJobId: 'job-1' }), /Edit @Video1/)
})

test('citações: @Image1 no Muse, Image 1 no HappyWan', () => {
  const refs = [{ path: 'a.png', kind: 'image' }, { path: 'b.mp4', kind: 'video' }, { path: 'c.png', kind: 'image' }]
  assert.equal(core.refsSummary(refs, 'meta/muse-video-2'), '@Image1: a.png, @Video1: b.mp4, @Image2: c.png')
  assert.equal(core.refsSummary(refs, 'alibaba/happywan'), 'Image 1: a.png, Video 1: b.mp4, Image 2: c.png')
  const sent = [{ code: 'ANA', name: 'Ana', lock: 'short red hair' }]
  const p = buildVideoPrompt({ prompt: '[[ANA]] walks in the rain.' }, { sent, all: sent, citation: 'at' })
  assert.match(p, /@Image1 walks in the rain/)
  assert.match(p, /@Image1 is Ana/)
})

test('preços sem internet: tabela embutida de HappyWan Prime e Muse', () => {
  assert.equal(core.estimateCost('720p', 10, 'alibaba/happywan-prime'), 1.4)
  assert.equal(core.estimateCost('1080p', 5, 'alibaba/happywan-prime'), 1.4)
  assert.equal(core.estimateCost('720p', 10, 'meta/muse-video-2'), 0.8)
  assert.equal(core.estimateCost('720p', 10, 'meta/muse-video-2', 20), 2.4)
  assert.equal(core.estimateCost('720p', 10, 'modelo/desconhecido'), null)
})

test('catálogo ao vivo: lê video_output_seconds (Muse) e o preço do vídeo enviado', () => {
  const r = vm.parsePricing(MUSE_API.pricing_skus, ['720p'])
  assert.deepEqual(r.price, { '720p': 0.08 })
  assert.deepEqual(r.input, { '*': 0.08 })
  const spec = vm.specFromApi(MUSE_API)
  assert.equal(spec.refImages, 20)
  assert.deepEqual(spec.frames, [])
  assert.equal(spec.audioAlways, true)
  assert.equal(spec.citation, 'at')
})

test('Estúdio/CLI sem internet: Muse e Prime aparecem no catálogo embutido com preço', async () => {
  assert.equal(await vm.estimateLive('meta/muse-video-2', '720p', 10), 0.8)
  assert.equal(await vm.estimateLive('meta/muse-video-2', '720p', 10, 30), 3.2)
  assert.equal(await vm.estimateLive('alibaba/happywan-prime', '1080p', 10), 2.8)
  const list = vm.describeModels(vm.cachedModels(), 'alibaba/happywan')
  const muse = list.find((m) => m.id === 'meta/muse-video-2')
  assert.ok(muse)
  assert.equal(muse.studioCompatible, false) // sem quadro inicial: o Estúdio avisa que tem menos continuidade
})

test('vídeo enviado: referência por URL conta o pior caso do modelo (nunca subestima)', async () => {
  assert.equal(await core.inputVideoSeconds({ model: 'meta/muse-video-2', references: [{ path: 'https://x.test/v.mp4', kind: 'video' }] }), 30)
  assert.equal(await core.inputVideoSeconds({ model: 'meta/muse-video-2', references: [{ path: 'https://x.test/a.png', kind: 'image' }] }), 0)
})
