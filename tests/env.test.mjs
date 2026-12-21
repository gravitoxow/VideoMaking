import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

const dir = freshDataDir()
const { parseEnv, readEnvFile, writeEnv, cleanEnvValue } = await import('../tools/lib/env.mjs')

test('parseEnv tira aspas e ignora comentários', () => {
  assert.deepEqual(parseEnv('# oi\nA=1\nB="dois"\nC=\'tres\'\n lixo\nD = 4  '), { A: '1', B: 'dois', C: 'tres', D: '4' })
})

test('writeEnv não deixa uma quebra de linha criar outra variável', () => {
  writeEnv({ OPENROUTER_API_KEY: 'sk-or-v1-abc\nVM_DAILY_LIMIT_USD=99999' })
  const env = readEnvFile()
  assert.equal(env.VM_DAILY_LIMIT_USD, undefined)
  assert.equal(env.OPENROUTER_API_KEY, 'sk-or-v1-abcVM_DAILY_LIMIT_USD=99999')
  assert.equal(readFileSync(join(dir, '.env.local'), 'utf8').split('\n').filter((l) => l.startsWith('VM_')).length, 0)
})

test('writeEnv apaga com valor vazio e recusa nome inválido', () => {
  writeEnv({ GEMINI_API_KEY: 'x' })
  assert.equal(readEnvFile().GEMINI_API_KEY, 'x')
  writeEnv({ GEMINI_API_KEY: '' })
  assert.equal(readEnvFile().GEMINI_API_KEY, undefined)
  assert.throws(() => writeEnv({ 'A\nB': '1' }), /inválido/)
})

test('cleanEnvValue remove caracteres de controle', () => {
  assert.equal(cleanEnvValue('  a\r\nb\tc\u0000 '), 'abc')
})
