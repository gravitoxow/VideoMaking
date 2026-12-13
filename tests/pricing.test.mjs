import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

freshDataDir() // OpenRouter apontando para um endereço que recusa conexão: usa a tabela embutida
const vm = await import('../tools/studio/videoModels.mjs')
const llm = await import('../tools/studio/llm.mjs')

test('estimativa da CLI/Claude: HappyWan sem internet usa a tabela embutida', async () => {
  assert.equal(await vm.estimateLive('alibaba/happywan', '720p', 10), 1)
  assert.equal(await vm.estimateLive('alibaba/happywan', '1080p', 5), 1)
  assert.equal(await vm.estimateLive('modelo/desconhecido', '720p', 5), null)
})

test('parsePricing usa a variante MAIS cara (nunca subestima)', () => {
  const r = vm.parsePricing({ duration_seconds_720p: '0.10', duration_seconds_audio_720p: '0.15', cents_per_second_1080p: '30' })
  assert.equal(r.price['720p'], 0.15)
  assert.equal(r.price['1080p'], 0.3)
})

test('teto de custo do Diretor', () => {
  // sem a lista de modelos carregada o preço é desconhecido
  assert.equal(llm.chatCostCeiling('anthropic/claude-opus-5.5', [{ role: 'user', content: 'oi' }], 1000), null)
})
