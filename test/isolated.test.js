import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

let tool
apply({ tools: { register(value) { tool = value } } })
const dir = mkdtempSync(join(tmpdir(), 'bridge-offline-'))
process.env.DSH_HOME = dir
// 无写端 FIFO：模拟外部存储同步读取永久阻塞，不连接任何桥。
process.env.DSH_RSU_TOKEN_FILE = join(dir, 'blocked')
execFileSync('mkfifo', [process.env.DSH_RSU_TOKEN_FILE])
process.env.DSH_ROOT_ASCEND_TOKEN = process.env.DSH_RSU_TOKEN_FILE
const args = { backend: 'rsu', command: 'fixture', timeoutMs: 1000 }
const blocked = { ...args, backend: 'ascend' }

test('rsu refuses a FIFO before opening a socket', { timeout: 2500 }, async () => {
  const result = await tool.execute(args)
  assert.equal(result.error, 'no-token')
})

test('blocked storage cannot block engine timers or prevent expiry', { timeout: 7500 }, async () => {
  let ticks = 0
  const pulse = setInterval(() => ticks++, 50)
  try {
    const result = await tool.execute(blocked)
    assert.equal(result.error, 'timeout')
    assert.equal(result.timedOut, true)
    assert.ok(ticks >= 25)
    assert.ok(result.durationMs >= 3900 && result.durationMs < 6500)
  } finally { clearInterval(pulse) }
})

test('cancel while storage is blocked; next call still completes', { timeout: 4500 }, async () => {
  const result = await tool.execute({ ...blocked, timeoutMs: 10000 }, { signal: AbortSignal.timeout(400) })
  assert.equal(result.error, 'cancelled')
  assert.ok(result.durationMs < 2000)
  const next = await tool.execute({ ...args, command: '' })
  assert.equal(next.error, 'empty-command')
})

test('isolated calls release slots after normal exit, cancellation and timeout', { timeout: 12000 }, async t => {
  let count = 0
  const server = createServer({ allowHalfOpen: true }, socket => {
    count++
    let body = ''
    socket.on('data', chunk => { body += chunk })
    socket.on('end', () => {
      const tag = /__RSU_DONE_[0-9a-f]+__/.exec(body)?.[0]
      socket.end(`fixture\n\n${tag} 0\n`)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const file = join(dir, 'dummy')
  writeFileSync(file, 'fixture\n')
  const mock = () => {
    process.env.DSH_RSU_TOKEN_FILE = file
    process.env.DSH_RSU_PORT = String(server.address().port)
  }
  mock()
  await delay(500) // 前一个测试取消后给同步阻塞的子进程留出回收时间。
  for (let i = 0; i < 10; i++) {
    const result = await tool.execute(args)
    assert.equal(result.error, null, `request ${i + 1}: ${result.error}`)
    assert.equal(result.output.trim(), 'fixture')
    assert.equal(result.exitCode, 0)
  }
  assert.equal(count, 10)
  await delay(200)
  process.env.DSH_RSU_TOKEN_FILE = join(dir, 'blocked')
  const controller = new AbortController()
  const pending = Array.from({ length: 4 }, () => tool.execute(blocked, { signal: controller.signal }))
  try {
    assert.equal((await tool.execute(args)).error, 'busy')
    await delay(400)
  } finally { controller.abort() }
  for (const result of await Promise.all(pending)) assert.equal(result.error, 'cancelled')
  await delay(600)
  mock()
  const after = await Promise.all(Array.from({ length: 4 }, () => tool.execute(args)))
  assert.deepEqual(after.map(r => r.exitCode), [0, 0, 0, 0])
  assert.equal(count, 14)
})
