import test from 'node:test'
import assert from 'node:assert/strict'
import { parseReply, canFallback } from '../lib/reply.js'

test('waits for the final RC even across split digits and marker-like output', () => {
  const output = '中文__RC__0\nAUTH_FAIL\n'
  const text = output + '__RC__124\n'
  for (let i = 0; i <= text.length; i++) assert.equal(parseReply(text.slice(0, i), null, false), null)
  assert.deepEqual(parseReply(text, null, true), { output, exitCode: 124 })
  assert.equal(parseReply('__RC__0\nmore', null, true), null)
  assert.equal(parseReply('__RC__0', null, true).exitCode, 0)
})

test('tagged replies need a newline or EOF', () => {
  assert.equal(parseReply('x\nTAG 1', 'TAG', false), null)
  assert.deepEqual(parseReply('x\nTAG 127\n', 'TAG', false), { output: 'x', exitCode: 127 })
})

test('no replay after ambiguous failures or cancellation', () => {
  for (const error of ['closed', 'outcome-unknown', 'ECONNRESET', 'http-502', 'cancelled', 'timeout', 'auth-failed']) {
    assert.equal(canFallback({ exitCode: null, error }), false)
  }
  assert.equal(canFallback({ exitCode: null, error: 'ECONNREFUSED' }), true)
})
