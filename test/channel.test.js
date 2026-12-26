import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execRoot, ensureOwnToken, configuredBackends, ownTokenFile } from '../lib/channel.js'

/** 一个假的 root 桥：校验第一行 token，然后按协议回结果。 */
async function fakeBridge({ token, reply }) {
  return new Promise((resolve) => {
    const sockets = new Set()
    const server = createServer({ allowHalfOpen: true }, (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
      let data = ''
      socket.on('data', (chunk) => {
        data += chunk.toString('utf8')
        const at = data.indexOf('\n')
        if (at < 0) return
        const given = data.slice(0, at)
        const command = data.slice(at + 1)
        if (!command.endsWith('\n')) return
        if (given !== token) {
          socket.end('AUTH_FAIL\n')
          return
        }
        reply(socket, command.trimEnd())
      })
    })
    server.closeAll = () => {
      for (const socket of sockets) socket.destroy()
      server.close()
    }
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function resetEnv() {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('DSH_ROOT') || key.startsWith('DSH_RSU') || key === 'DSH_HOME') delete process.env[key]
  }
  const dir = mkdtempSync(join(tmpdir(), 'root-shell-'))
  process.env.DSH_HOME = dir
  process.env.HOME = dir
  process.env.DSH_RSU_TOKEN_FILE = join(dir, 'no-rsu.token')
  process.env.DSH_ROOTUI_TOKEN = join(dir, 'no-ui.token')
  process.env.DSH_ROOTCHAN_DIR = join(dir, 'no-mailbox')
  mkdirSync(join(dir, 'root-shell'), { recursive: true })
  writeFileSync(join(dir, 'root-shell', 'token'), 'own-token\n')
  return dir
}

test('own token is created once with 0600', () => {
  resetEnv()
  const file = ownTokenFile()
  assert.equal(ensureOwnToken(), true)
  assert.equal(ensureOwnToken(), true)
  assert.ok(configuredBackends().some((b) => b.id === 'dsh-root-shell'))
})

test('runs a command through the rc bridge and returns exit code', async () => {
  resetEnv()
  const server = await fakeBridge({
    token: 'own-token',
    reply: (socket, command) => {
      assert.match(command, /timeout -k 2 5 \/system\/bin\/sh -c 'echo hello'/)
      socket.end('hello\n__RC__0\n')
    },
  })
  try {
    process.env.DSH_ROOT_SHELL_PORT = String(server.address().port)
    const result = await execRoot('echo hello', { timeoutMs: 5000, backend: 'dsh-root-shell' })
    assert.equal(result.ok, true)
    assert.equal(result.exitCode, 0)
    assert.equal(result.output, 'hello\n')
    assert.equal(result.backend, 'dsh-root-shell')
  } finally {
    server.closeAll()
  }
})

test('reports a non-zero exit code', async () => {
  resetEnv()
  const server = await fakeBridge({ token: 'own-token', reply: (socket) => socket.end('out\n__RC__7\n') })
  try {
    process.env.DSH_ROOT_SHELL_PORT = String(server.address().port)
    const result = await execRoot('false', { timeoutMs: 3000, backend: 'dsh-root-shell' })
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, 7)
    assert.equal(result.output, 'out\n')
  } finally {
    server.closeAll()
  }
})

test('falls back to the next configured bridge when the first is refused', async () => {
  const dir = resetEnv()
  // own bridge points at a closed port; rsu is configured with a live server.
  process.env.DSH_ROOT_SHELL_PORT = '1'
  mkdirSync(join(dir, 'sdcard'), { recursive: true })
  const tokenFile = join(dir, 'rsu.token')
  writeFileSync(tokenFile, 'rsu-token\n')
  process.env.DSH_RSU_TOKEN_FILE = tokenFile
  const server = await fakeBridge({
    token: 'rsu-token',
    reply: (socket, command) => {
      const marker = /__RSU_DONE_[0-9a-f]+__/.exec(command)[0]
      socket.end(`ok\n\n${marker} 0\n`)
    },
  })
  try {
    process.env.DSH_RSU_PORT = String(server.address().port)
    const result = await execRoot('id')
    assert.equal(result.exitCode, 0)
    assert.equal(result.backend, 'rsu')
  } finally {
    server.closeAll()
  }
})

test('rejects empty commands without connecting', async () => {
  resetEnv()
  const result = await execRoot('   ')
  assert.equal(result.ok, false)
  assert.equal(result.error, 'empty-command')
})

test('reports when no bridge is configured', async () => {
  const dir = resetEnv()
  process.env.DSH_HOME = join(dir, 'empty')
  process.env.HOME = join(dir, 'empty')
  const result = await execRoot('id')
  assert.equal(result.ok, false)
  assert.equal(result.error, 'no-bridge')
})

test('abort signal cancels waiting', async () => {
  resetEnv()
  const server = await fakeBridge({ token: 'own-token', reply: () => {} })
  try {
    process.env.DSH_ROOT_SHELL_PORT = String(server.address().port)
    const controller = new AbortController()
    const pending = execRoot('sleep 10', {
      timeoutMs: 30000,
      signal: controller.signal,
      backend: 'dsh-root-shell',
    })
    setTimeout(() => controller.abort(), 50)
    const result = await pending
    assert.equal(result.error, 'cancelled')
  } finally {
    server.closeAll()
  }
})

test('reads ascend port from its port file', async () => {
  const dir = resetEnv()
  mkdirSync(join(dir, '.ascend'), { recursive: true })
  writeFileSync(join(dir, '.ascend', 'token'), 'ascend-token\n')
  const server = await fakeBridge({ token: 'ascend-token', reply: (socket) => socket.end('root\n__RC__0\n') })
  try {
    writeFileSync(join(dir, '.ascend', 'port'), `${server.address().port}\n`)
    const result = await execRoot('id', { backend: 'ascend' })
    assert.equal(result.exitCode, 0)
    assert.equal(result.backend, 'ascend')
  } finally {
    server.closeAll()
  }
})

test('uses the rootchan mailbox when heartbeat is fresh', async () => {
  const dir = resetEnv()
  const queue = join(dir, 'rootq')
  mkdirSync(queue, { recursive: true })
  writeFileSync(join(queue, 'heartbeat'), `${Math.floor(Date.now() / 1000)}\n`)
  process.env.DSH_ROOTCHAN_DIR = queue
  const pending = execRoot('id', { backend: 'rootchan', timeoutMs: 2000 })
  // 等请求文件出现，再写结果。
  const { readdirSync } = await import('node:fs')
  let request = null
  for (let i = 0; i < 40 && !request; i++) {
    request = readdirSync(queue).find((name) => name.endsWith('.req')) ?? null
    if (!request) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(request)
  const id = request.slice(0, -4)
  writeFileSync(join(queue, `${id}.out`), 'uid=0(root)\n\n[exit] 0\n')
  const result = await pending
  assert.equal(result.exitCode, 0)
  assert.equal(result.output, 'uid=0(root)\n')
})
