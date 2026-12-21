import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLoopbackHost, isLoopbackOrigin, rejectReason } from '../tools/lib/security.mjs'

const req = (headers) => ({ headers, socket: { remoteAddress: '127.0.0.1' } })

test('Host precisa ser do próprio computador (barra DNS rebinding)', () => {
  for (const h of ['localhost:5173', '127.0.0.1:47831', '[::1]:47831', 'LOCALHOST']) assert.ok(isLoopbackHost(h), h)
  for (const h of ['evil.com', 'evil.com:47831', '127.0.0.1.evil.com', '', undefined]) assert.ok(!isLoopbackHost(h), String(h))
})

test('Origin de fora é recusado (barra CSRF)', () => {
  assert.ok(isLoopbackOrigin(undefined))
  assert.ok(isLoopbackOrigin('http://localhost:5173'))
  assert.ok(isLoopbackOrigin('http://127.0.0.1:47831'))
  for (const o of ['https://evil.com', 'null', 'http://127.0.0.1.evil.com', 'file://', 'chrome-extension://abc']) assert.ok(!isLoopbackOrigin(o), o)
})

test('rejectReason combina as regras', () => {
  assert.equal(rejectReason(req({ host: '127.0.0.1:47831', origin: 'http://127.0.0.1:47831', 'sec-fetch-site': 'same-origin' })), null)
  assert.equal(rejectReason(req({ host: 'localhost:5173' })), null)
  assert.equal(rejectReason(req({ host: 'evil.com' })), 'host')
  assert.equal(rejectReason(req({ host: '127.0.0.1:47831', origin: 'https://evil.com' })), 'origin')
  assert.equal(rejectReason(req({ host: '127.0.0.1:47831', 'sec-fetch-site': 'cross-site' })), 'cross-site')
})
