// Catálogo real da OpenRouter (cópia de 21/12/2026): preços, limites e entradas de todos os modelos.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { arrange } from '../src/lib/layout.ts'
import { highlights, QUALITY, RANKING_SNAPSHOT } from '../src/lib/highlights.ts'
import { BUILTIN_MODELS, durationBounds, estimateCost, nearestDuration, nearestResolution, specFromApi, takesSource } from '../src/lib/models.ts'
import { freshDataDir } from './helpers.mjs'

freshDataDir()
const { parseRanking } = await import('../tools/lib/ranking.mjs')
const studio = await import('../tools/studio/videoModels.mjs')
const { data } = JSON.parse(readFileSync(new URL('./fixtures/openrouter-video-models.json', import.meta.url), 'utf8'))
const models = data.map((m) => specFromApi(m, BUILTIN_MODELS.find((b) => b.id === m.id)))
const get = (id) => models.find((m) => m.id === id)
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0005, `${a} ≠ ${b}`)

test('todos os modelos têm preço, menos o de ampliar (cobrado por megapixel)', () => {
  assert.equal(models.length, 36)
  const unknown = models.filter((m) => m.resolutions.concat(m.resolutions.length ? [] : [undefined]).some((r) => estimateCost(m, r, 5) == null))
  assert.deepEqual(unknown.map((m) => m.id), ['black-forest-labs/flux-video-upscale'])
})

test('preço de cada formato de cobrança', () => {
  near(estimateCost(get('alibaba/happywan-prime'), '4K', 10), 5.1) // não confunde com o preço HDR
  near(estimateCost(get('google/veo-3.1'), '720p', 8), 3.2)
  near(estimateCost(get('google/veo-3.1'), '720p', 8, 0, { audio: false }), 1.6)
  near(estimateCost(get('x-ai/grok-imagine-video-1.5-lite'), '720p', 10, 0, { images: 1 }), 0.31)
  near(estimateCost(get('heygen/heygen-video-1'), '768p', 10), 0.35)
  near(estimateCost(get('heygen/heygen-video-1'), '768p', 10, 0, { references: true, images: 2 }), 0.58)
  near(estimateCost(get('runway/aleph-2'), undefined, 1), 0.56) // mínimo por pedido
  // Seedance cobra por tokens: a página do modelo mostra US$ 0,2527/s em 720p, e o app soma 10% de folga
  const seedance = get('bytedance/seedance-2.6')
  near(estimateCost(seedance, '720p', 1), 0.27799)
  assert.ok(seedance.priceApprox && estimateCost(seedance, '720p', 5, 5) > estimateCost(seedance, '720p', 5))
})

test('limites: sem duração negativa, resolução em ordem e ajuste ao mais próximo', () => {
  for (const m of models) assert.ok(durationBounds(m).min > 0, m.id)
  assert.deepEqual(durationBounds(get('bytedance/seedance-2.6')), { min: 4, max: 30 })
  assert.equal(get('google/gemini-omni-1.2-flash').resolutions[0], '360p')
  assert.equal(get('google/gemini-omni-1.2-flash').defaultResolution, '720p')
  assert.equal(nearestDuration(get('google/veo-3.1-lite'), 5), 4)
  assert.equal(nearestResolution(get('minimax/hailuo-3-max'), '720p'), '768p')
})

test('campos que o modelo recusaria não são oferecidos', () => {
  assert.equal(get('alibaba/happyhorse-1.1').audioAlways, true)
  assert.equal(get('google/veo-3.1').audioAlways, undefined)
  assert.equal(get('minimax/hailuo-3').seed, false)
  assert.equal(get('alibaba/wan-3.0').seed, true)
})

test('avatares, edição e ampliação têm as entradas certas', () => {
  assert.equal(get('heygen/heygen-avatar-6').lengthFrom, 'audio')
  assert.deepEqual(get('heygen/heygen-avatar-6').frameImages, [])
  for (const id of ['runway/aleph-2', 'black-forest-labs/flux-video-edit', 'black-forest-labs/flux-video-upscale']) {
    assert.ok(takesSource(get(id)) && get(id).lengthFrom === 'video' && !get(id).references.video, id)
  }
  assert.deepEqual(get('black-forest-labs/flux-video-upscale').upscale, { min: 1.5, max: 3 })
  assert.equal(get('bytedance/seedance-2.6').refsUnconfirmed, false)
  assert.equal(get('runway/gen-4.5').refsUnconfirmed, true)
  assert.equal(get('alibaba/happywan').refLimitUnknown, false)
})

test('destaques: ordem do ranking, sem repetir, com lançamentos', () => {
  const now = Date.UTC(2026, 11, 21, 23)
  const sections = highlights(models, RANKING_SNAPSHOT.ids, now)
  assert.deepEqual(sections.map((s) => s.title), ['Mais usados', 'Mais bem avaliados', 'Lançamentos'])
  assert.equal(sections[0].models[0].id, 'alibaba/wan-3.0')
  const ids = sections.flatMap((s) => s.models.map((m) => m.id))
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(sections[2].models.some((m) => m.id === 'tbc/mischief-2'))
  for (const id of [...Object.keys(QUALITY), ...RANKING_SNAPSHOT.ids]) assert.ok(get(id), id)
})

test('ranking lido da página da OpenRouter', () => {
  const list = { '@graph': [{ '@type': 'BreadcrumbList', itemListElement: [] }, { '@type': 'ItemList', itemListElement: [{ position: 2, item: 'https://openrouter.ai/b/dois' }, { position: 1, item: 'https://openrouter.ai/a/um-1.0' }, { position: 3, item: 'https://openrouter.ai/c/tres' }] }] }
  assert.deepEqual(parseRanking(`<script type="application/ld+json">{quebrado</script><script type="application/ld+json">${JSON.stringify(list)}</script>`), ['a/um-1.0', 'b/dois', 'c/tres'])
  assert.deepEqual(parseRanking('<html>sem lista</html>'), [])
})

test('Estúdio: mesmo catálogo, pelo preço mais alto entre as variantes', () => {
  const m = studio.specFromApi(data.find((x) => x.id === 'heygen/heygen-video-1'))
  assert.equal(m.price['768p'], 0.05)
  assert.equal(m.audioAlways, true)
  assert.equal(studio.specFromApi(data.find((x) => x.id === 'bytedance/seedance-2.6')).durations.min, 4)
})

test('organizar: colunas sem sobrepor, fluxos separados um embaixo do outro', () => {
  const box = (id, y, height = 200) => ({ id, x: 0, y, width: 280, height })
  const pos = arrange([box('texto', 0), box('foto', 10), box('gera', 20, 600), box('estende', 30, 600), box('solto', 40)], [
    { source: 'texto', target: 'gera' },
    { source: 'foto', target: 'gera' },
    { source: 'gera', target: 'estende' },
  ])
  assert.ok(pos.get('texto').x < pos.get('gera').x && pos.get('gera').x < pos.get('estende').x)
  assert.ok(pos.get('foto').y >= pos.get('texto').y + 200)
  assert.ok(pos.get('solto').y >= 600)
})
