import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync } from 'node:fs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rsuResponse, runRsu } from '../lib/rsu.js'

const tag = '__RSU_DONE_1122334455667788__'

test('rsu framing preserves UTF-8 and partial exit digits at every split', () => {
  const data = Buffer.from(`中文\n__RC__0\n\n${tag} 124\r\n`)
  for (let i = 0; i < data.length; i++) {
    const decoder = rsuResponse(tag)
    assert.equal(decoder.push(data.subarray(0, i)), null)
    const reply = decoder.push(data.subarray(i))
    assert.equal(reply.exitCode, 124)
    assert.equal(reply.timedOut, true)
    assert.equal(reply.output, '中文\n__RC__0\n')
  }
  const decoder = rsuResponse(tag)
  assert.equal(decoder.push(Buffer.from(`a\n${tag} 1`)), null)
  assert.equal(decoder.push(Buffer.alloc(0), true).exitCode, 1)
})

test('rsu retains head and tail around ring boundaries and after large chunks', () => {
  for (const size of [0, 32767, 32768, 32769, 32896, 65535, 65536, 65537, 5000000]) {
    const text = 'a'.repeat(size)
    const decoder = rsuResponse(tag)
    decoder.push(Buffer.from(text))
    const result = decoder.push(Buffer.from(`\n${tag} 0\n`))
    if (size <= 65536) assert.equal(result.output, text)
    else assert.equal(result.output, `${text.slice(0, 32768)}\n…[输出已截断]…\n${text.slice(-32768)}`)
  }
  const decoder = rsuResponse(tag)
  for (let i = 0; i < 40000; i++) decoder.push(Buffer.from('中'))
  const result = decoder.push(Buffer.from(`尾\n${tag} 17\n`))
  assert.equal(result.exitCode, 17)
  assert.ok(result.output.endsWith('尾'))
  assert.ok(!result.output.includes('�'))
})

async function mock(t, reply) {
  const tokenFile = join(mkdtempSync(join(tmpdir(), 'mock-rsu-')), 'fixture')
  writeFileSync(tokenFile, 'test-only')
  const server = createServer({ allowHalfOpen: true }, socket => {
    t.after(() => socket.destroy())
    let data = ''
    socket.on('data', chunk => { data += chunk })
    socket.once('end', () => reply(socket, /__RSU_DONE_[0-9a-f]+__/.exec(data)?.[0]))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { tokenFile, port: server.address().port, wrapped: 'fixture', timeoutMs: 1000 }
}

test('rsu completes without waiting for peer close', { timeout: 2200 }, async t => {
  const opts = await mock(t, (s, marker) => s.write(`ok\n${marker} 0\n`))
  const result = await runRsu(opts)
  assert.equal(result.output, 'ok')
  assert.equal(result.exitCode, 0)
})

test('rsu never treats partial output or a different marker as success', async t => {
  const opts = await mock(t, s => s.end('partial\n__RSU_DONE_wrong__ 0\n'))
  const result = await runRsu(opts)
  assert.equal(result.error, 'outcome-unknown')
  assert.equal(result.exitCode, null)
})

test('rsu cancels an open connection without retry', async t => {
  let count = 0
  const controller = new AbortController()
  const opts = await mock(t, () => { count++; controller.abort() })
  const result = await runRsu({ ...opts, signal: controller.signal })
  assert.equal(result.error, 'cancelled')
  assert.equal(count, 1)
})

test('two successful calls release both workers and the parent exits naturally', { timeout: 8000 }, async t => {
  let requests = 0
  const opts = await mock(t, (s, marker) => {
    requests++
    s.write(`fixture\n${marker} 0\n`)
  })
  const home = mkdtempSync(join(tmpdir(), 'mock-rsu-host-'))
  const script = `
    import { apply } from ${JSON.stringify(new URL('../index.js', import.meta.url).href)}
    let tool
    apply({ tools: { register(t) { tool = t } } })
    for (let i = 0; i < 2; i++) {
      const result = await tool.execute({ command: 'fixture', backend: 'rsu', timeoutMs: 1000 })
      if (result.exitCode !== 0 || result.output !== 'fixture') throw Error('unexpected response')
    }
    console.log('done')
  `
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], {
    timeout: 6000, killSignal: 'SIGKILL',
    env: { ...process.env, DSH_HOME: home, DSH_RSU_TOKEN_FILE: opts.tokenFile,
      DSH_RSU_PORT: String(opts.port), DSH_ROOT_SHELL_DIAGNOSTICS: '1' },
  })
  assert.equal(stdout.trim(), 'done')
  assert.equal(requests, 2)
  for (const slot of [0, 1]) {
    const path = join(home, 'root-shell', 'diagnostics', `${slot}-host.json`)
    const stages = JSON.parse(readFileSync(path, 'utf8')).history.map(item => item.stage)
    assert.deepEqual(stages, ['launch', 'ready', 'complete', 'released'])
  }
})
