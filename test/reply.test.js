import test from 'node:test'
import assert from 'node:assert/strict'
import { parseReply, canFallback } from '../lib/reply.js'

test('uses the final RC even with marker-like output', () => {
  const output = '中文__RC__0\nAUTH_FAIL\n'
  const text = output + '__RC__124\n'
  assert.deepEqual(parseReply(text), { output, exitCode: 124 })
  assert.equal(parseReply('__RC__0\nmore'), null)
  assert.equal(parseReply('__RC__0').exitCode, 0)
})

test('no replay after ambiguous failures or cancellation', () => {
  for (const error of ['closed', 'outcome-unknown', 'ECONNRESET', 'http-502', 'cancelled', 'timeout', 'auth-failed']) {
    assert.equal(canFallback({ exitCode: null, error }), false)
  }
  assert.equal(canFallback({ exitCode: null, error: 'ECONNREFUSED' }), true)
})
