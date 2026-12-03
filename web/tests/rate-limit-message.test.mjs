import test from 'node:test'
import assert from 'node:assert/strict'
import { retryAfterSeconds, RATE_LIMIT_MESSAGE } from '../src/lib/rate-limit.ts'

test('429 copy is the agreed friendly sentence, not the raw server text', () => {
  assert.equal(RATE_LIMIT_MESSAGE, 'Too many attempts. Please wait a few seconds and try again.')
  assert.doesNotMatch(RATE_LIMIT_MESSAGE, /moving too fast/i)
})

test('Retry-After parses delta-seconds for the countdown', () => {
  assert.equal(retryAfterSeconds('3'), 3)
  assert.equal(retryAfterSeconds('0'), 0)
  assert.equal(retryAfterSeconds(' 7 '), 7)
  assert.equal(retryAfterSeconds(4), 4)
})

test('Retry-After rounds fractional seconds up so the button never unlocks early', () => {
  assert.equal(retryAfterSeconds('2.2'), 3)
})

test('Retry-After accepts an HTTP date and never returns a negative wait', () => {
  const now = Date.parse('2026-11-29T00:00:00Z')
  assert.equal(retryAfterSeconds(new Date(now + 5000).toUTCString(), now), 5)
  assert.equal(retryAfterSeconds(new Date(now - 5000).toUTCString(), now), 0)
})

test('Retry-After returns null for missing or unparseable values', () => {
  assert.equal(retryAfterSeconds(null), null)
  assert.equal(retryAfterSeconds(undefined), null)
  assert.equal(retryAfterSeconds(''), null)
  assert.equal(retryAfterSeconds('soon'), null)
})
