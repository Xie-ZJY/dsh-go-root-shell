import test from 'node:test'
import assert from 'node:assert/strict'
import { Duplex } from 'node:stream'
import { tcpExec, postReply } from '../lib/transport.js'
import { canFallback } from '../lib/reply.js'

function mockStream() {
  const socket = new Duplex({ read() {}, write(_buf, _enc, cb) { cb() } })
  const pending = tcpExec(() => socket, { port: 1234, payload: 'fixture', timeoutMs: 1000 })
  socket.emit('connect')
  return { socket, pending }
}

test('UTF-8 and RC may arrive one byte at a time', async () => {
  const { socket, pending } = mockStream()
  for (const byte of Buffer.from('测试\n__RC__124\n')) socket.push(Buffer.from([byte]))
  socket.push(null)
  const result = await pending
  assert.equal(result.output, '测试\n')
  assert.equal(result.exitCode, 124)
  assert.equal(result.timedOut, true)
})

test('lost response after send is not replayed', async () => {
  const { socket, pending } = mockStream()
  socket.destroy(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))
  const result = await pending
  assert.equal(result.error, 'outcome-unknown')
  assert.equal(canFallback(result), false)
})

test('invalid port and pre-cancellation never open a socket', async () => {
  const unexpected = () => assert.fail('unexpected connect')
  assert.equal((await tcpExec(unexpected, { port: NaN })).error, 'invalid-port')
  assert.equal((await tcpExec(unexpected, { port: 1234, signal: AbortSignal.abort() })).error, 'cancelled')
})

test('HTTP failures stop fallback and redirects are disabled', async () => {
  for (const [status, expected] of [[401, 'auth-failed'], [429, 'busy'], [502, 'http-502']]) {
    let options
    const result = await postReply('fixture', {}, null, 1000, () => null, async (_, init) => {
      options = init
      return new Response('', { status })
    })
    assert.equal(options.redirect, 'error')
    assert.equal(result.error, expected)
    assert.equal(canFallback(result), false)
  }
})
