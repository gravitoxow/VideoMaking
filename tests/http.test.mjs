import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRange } from '../tools/lib/http.mjs'

test('parseRange entende os formatos que o <video> usa', () => {
  assert.deepEqual(parseRange('bytes=0-', 1000), { start: 0, end: 999 })
  assert.deepEqual(parseRange('bytes=100-199', 1000), { start: 100, end: 199 })
  assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 }) // fim além do arquivo: corta
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 }) // últimos 100 bytes
  assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999 })
  assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=500-100', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=-0', 1000), 'unsatisfiable')
  assert.equal(parseRange('items=0-1', 1000), null)
  assert.equal(parseRange('bytes=-', 1000), null)
})
