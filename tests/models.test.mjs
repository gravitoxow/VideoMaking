// Funções puras do app (TypeScript), rodadas direto pelo Node (que já entende TypeScript simples).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILTIN_MODELS, durationBounds, estimateCost, specFromApi } from '../src/lib/models.ts'

const happy = BUILTIN_MODELS.find((m) => m.id === 'alibaba/happywan')

test('preço do HappyWan por resolução', () => {
  assert.equal(estimateCost(happy, '480p', 10), 0.5)
  assert.equal(estimateCost(happy, '1080p', 15), 3)
})

test('modelo sincronizado sem preço = desconhecido (o app avisa na confirmação)', () => {
  const m = specFromApi({ id: 'x/y', name: 'X: Y', pricing_skus: { per_image: '1' } })
  assert.equal(estimateCost(m, '720p', 5), null)
  assert.deepEqual(durationBounds({ ...m, durations: [8, 4, 6] }), { min: 4, max: 8, list: [4, 6, 8] })
})
