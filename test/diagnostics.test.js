import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runIsolated } from '../lib/isolated.js'

test('separate host and worker heartbeats during a simulated host pause', { timeout: 9000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'trace-fixture-'))
  process.env.DSH_HOME = dir
  process.env.DSH_ROOT_SHELL_DIAGNOSTICS = '1'
  process.env.DSH_RSU_TOKEN_FILE = join(dir, 'fake')
  writeFileSync(process.env.DSH_RSU_TOKEN_FILE, 'fixture-private-token')
  let connected
  const accepted = new Promise(resolve => { connected = resolve })
  const server = createServer({ allowHalfOpen: true }, s => {
    t.after(() => s.destroy())
    s.once('data', () => connected(s))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  process.env.DSH_RSU_PORT = String(server.address().port)
  const result = runIsolated('fixture-private-command', { backend: 'rsu', timeoutMs: 2000 })
  const socket = await accepted
  await delay(300)
  const read = side => {
    const raw = readFileSync(join(dir, 'root-shell', 'diagnostics', `0-${side}.json`), 'utf8')
    assert.doesNotMatch(raw, /fixture-private/)
    return JSON.parse(raw)
  }
  const host = read('host')
  const worker = read('worker')
  assert.equal(host.started, worker.started)
  assert.equal(worker.history.at(-1).stage, 'waiting')
  // 仅暂停此测试进程，真正的 DSH 引擎不参与。
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1800)
  assert.equal(read('host').heartbeat, host.heartbeat)
  assert.ok(read('worker').heartbeat > worker.heartbeat)
  socket.write('fixture-private-output')
  await delay(400)
  assert.ok(read('host').heartbeat > host.heartbeat)
  assert.equal(read('worker').history.at(-1).stage, 'receiving')
  assert.equal((await result).error, 'timeout')
  await delay(400)
  const stages = read('host').history.map(item => item.stage)
  assert.ok(stages.includes('timeout'))
  assert.equal(stages.at(-1), 'released')
  read('worker')
})
