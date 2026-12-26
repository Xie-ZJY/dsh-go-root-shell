// 手机 root 通道客户端。
//
// 插件本身不获取 root；它连接手机上已经装好的 root 桥。按顺序尝试：
//   dsh-root-shell 模块（本仓库附带，127.0.0.1:47220）
//   Ascend             （127.0.0.1:47777）
//   dsh-root-bridge    （127.0.0.1:47913）
//   rsu                （127.0.0.1:47219，旧脚本）
//   RootAgent          （HTTP 127.0.0.1:47831）
//   dsh-go-root-ui     （HTTP 127.0.0.1:7000）
//   dshgo-rootchan     （/dev/shm/rootq 文件信箱）
// 每个后端都可以用环境变量覆盖路径和端口，方便测试和特殊布局。
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { canFallback, fail, trimOutput } from './reply.js'
import { tcpExec, postReply } from './transport.js'

export const DEFAULT_TIMEOUT_MS = 30_000
export const MAX_TIMEOUT_MS = 50_000

const dshHome = () => process.env.DSH_HOME || join(homedir(), '.dsh')
const home = () => process.env.HOME || homedir()
const env = (name) => {
  const value = process.env[name]
  return typeof value === 'string' && value !== '' ? value : undefined
}

function readToken(file) {
  try {
    const token = readFileSync(file, 'utf8').trim()
    return token === '' ? null : token
  } catch {
    return null
  }
}

function shq(text) {
  return `'${String(text).replace(/'/g, `'\\''`)}'`
}

export function clampTimeout(value) {
  if (!Number.isFinite(value)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(1_000, Math.round(value)))
}

export function ownTokenFile() {
  return env('DSH_ROOT_SHELL_TOKEN_FILE') || join(dshHome(), 'root-shell', 'token')
}

/** 给随附的 root 模块准备一个只属于本机 App 的 token；模块每次连接时读取它。 */
export function ensureOwnToken() {
  const file = ownTokenFile()
  if (readToken(file)) return true
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, `${randomBytes(24).toString('hex')}\n`, { mode: 0o600 })
    return true
  } catch {
    return false
  }
}

function secondsOf(timeoutMs) {
  return Math.max(1, Math.ceil(timeoutMs / 1000))
}

function wrap(command, timeoutMs) {
  return `timeout -k 2 ${secondsOf(timeoutMs)} /system/bin/sh -c ${shq(command)}`
}

function rcBackend({ id, label, tokenFile, port, portFile, defaultPort }) {
  const resolvePort = () => {
    const explicit = port ?? env(`${id.toUpperCase().replace(/-/g, '_')}_PORT`)
    if (explicit) return Number(explicit)
    if (portFile) {
      try {
        const fromFile = Number(readFileSync(portFile, 'utf8').trim())
        if (Number.isInteger(fromFile) && fromFile > 0 && fromFile < 65536) return fromFile
      } catch { /* fall through */ }
    }
    return defaultPort
  }
  return {
    id,
    label,
    configured: () => readToken(tokenFile) !== null,
    async run(command, { timeoutMs, signal }) {
      const token = readToken(tokenFile)
      if (!token) return fail('no-token')
      return tcpExec(connect, {
        port: resolvePort(),
        payload: `${token}\n${wrap(command, timeoutMs)}\n`,
        timeoutMs,
        signal,
      })
    },
  }
}

function ownBackend() {
  return rcBackend({
    id: 'dsh-root-shell',
    label: 'dsh-root-shell 模块',
    tokenFile: ownTokenFile(),
    port: env('DSH_ROOT_SHELL_PORT') ? Number(env('DSH_ROOT_SHELL_PORT')) : undefined,
    defaultPort: 47220,
  })
}

function ascendBackend() {
  return rcBackend({
    id: 'ascend',
    label: 'Ascend',
    tokenFile: env('DSH_ROOT_ASCEND_TOKEN') || join(home(), '.ascend', 'token'),
    portFile: env('DSH_ROOT_ASCEND_PORT_FILE') || join(home(), '.ascend', 'port'),
    port: env('DSH_ROOT_ASCEND_PORT') ? Number(env('DSH_ROOT_ASCEND_PORT')) : undefined,
    defaultPort: 47777,
  })
}

function rootdBridgeBackend() {
  return rcBackend({
    id: 'dsh-root-bridge',
    label: 'dsh-root-bridge',
    tokenFile: env('DSH_ROOTD_TOKEN') || join(dshHome(), 'rootd', 'token'),
    portFile: join(dshHome(), 'rootd', 'port'),
    port: env('DSH_ROOTD_PORT') ? Number(env('DSH_ROOTD_PORT')) : undefined,
    defaultPort: 47913,
  })
}

function rsuBackend() {
  const tokenFile = env('DSH_RSU_TOKEN_FILE') || '/sdcard/Download/DSH-Go/rsu.token'
  const port = env('DSH_RSU_PORT') ? Number(env('DSH_RSU_PORT')) : 47219
  return {
    id: 'rsu',
    label: 'rsu',
    configured: () => readToken(tokenFile) !== null,
    async run(command, { timeoutMs, signal }) {
      const token = readToken(tokenFile)
      if (!token) return fail('no-token')
      const marker = `__RSU_DONE_${randomBytes(4).toString('hex')}__`
      const script = `${wrap(command, timeoutMs)} 2>&1\n__ds_rc=$?\necho\necho "${marker} $__ds_rc"\n`
      return tcpExec(connect, { port, payload: `${token}\n${script}`, marker, timeoutMs, signal })
    },
  }
}

function rootAgentBackend() {
  const tokenFile = env('DSH_ROOTAGENT_TOKEN') || join(dshHome(), 'rootagent-token')
  const port = env('DSH_ROOTAGENT_PORT') ? Number(env('DSH_ROOTAGENT_PORT')) : 47831
  return {
    id: 'rootagent',
    label: 'RootAgent',
    configured: () => readToken(tokenFile) !== null,
    async run(command, { timeoutMs, signal }) {
      const token = readToken(tokenFile)
      if (!token) return fail('no-token')
      return postReply(`http://127.0.0.1:${port}/exec`, {
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ cmd: command, timeoutMs }),
      }, signal, timeoutMs + 5_000, (text) => {
        let body = null
        try { body = JSON.parse(text) } catch { /* not JSON */ }
        if (!body || typeof body !== 'object') {
          return fail('outcome-unknown', { output: trimOutput(text) })
        }
        const code = Number.isInteger(body.code) ? body.code : Number.isInteger(body.exitCode) ? body.exitCode : 1
        const output = `${body.stdout ?? ''}${body.stderr ?? ''}`
        return {
          ok: code === 0 && !body.timedOut,
          exitCode: code,
          output: trimOutput(output),
          timedOut: body.timedOut === true,
          error: body.timedOut === true ? 'timeout' : null,
        }
      })
    },
  }
}

function rootUiBackend() {
  const tokenFile = env('DSH_ROOTUI_TOKEN') || '/usr/local/etc/dshgo.token'
  const port = env('DSH_ROOTUI_PORT') ? Number(env('DSH_ROOTUI_PORT')) : 7000
  return {
    id: 'dsh-go-root-ui',
    label: 'dsh-go-root-ui',
    configured: () => readToken(tokenFile) !== null,
    async run(command, { timeoutMs, signal }) {
      const token = readToken(tokenFile)
      if (!token) return fail('no-token')
      return postReply(`http://127.0.0.1:${port}/api/exec?token=${encodeURIComponent(token)}`, {
        headers: { 'content-type': 'text/plain' },
        body: wrap(command, timeoutMs),
      }, signal, timeoutMs + 8_000, (text, response) => {
        const header = Number(response.headers.get('x-exit-code'))
        const code = Number.isInteger(header) && response.headers.get('x-exit-code') !== null ? header : 0
        return {
          ok: code === 0,
          exitCode: code,
          output: trimOutput(text),
          timedOut: code === 124,
          error: null,
        }
      })
    },
  }
}

function rootchanBackend() {
  const dir = env('DSH_ROOTCHAN_DIR') || '/dev/shm/rootq'
  const readHeartbeat = () => {
    try {
      const value = Number(readFileSync(join(dir, 'heartbeat'), 'utf8').replace(/[^0-9]/g, ''))
      return Number.isFinite(value) && value > 0 ? value : null
    } catch {
      return null
    }
  }
  return {
    id: 'rootchan',
    label: 'dshgo-rootchan',
    configured: () => existsSync(dir) && readHeartbeat() !== null,
    async run(command, { timeoutMs, signal }) {
      const heartbeat = readHeartbeat()
      if (heartbeat === null || Math.floor(Date.now() / 1000) - heartbeat > 20) return fail('bridge-offline')
      const id = `dsh-${process.pid}-${randomBytes(4).toString('hex')}`
      const requestFile = join(dir, `${id}.req`)
      const outputFile = join(dir, `${id}.out`)
      try {
        writeFileSync(requestFile, `${wrap(command, timeoutMs)}\n`)
      } catch {
        return fail('write-failed')
      }
      const deadline = Date.now() + timeoutMs + 8_000
      try {
        while (Date.now() < deadline) {
          if (signal?.aborted) return fail('cancelled')
          if (existsSync(outputFile)) {
            const text = readFileSync(outputFile, 'utf8')
            try { unlinkSync(outputFile) } catch { /* ignore */ }
            const match = /\n?\[exit\] (\d+)\s*$/.exec(text)
            const code = match ? Number(match[1]) : 1
            const output = match ? text.slice(0, match.index) : text
            return {
              ok: code === 0,
              exitCode: code,
              output: trimOutput(output),
              timedOut: code === 124,
              error: null,
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        return fail('timeout', { timedOut: true })
      } finally {
        try { unlinkSync(requestFile) } catch { /* ignore */ }
      }
    },
  }
}

export function backends() {
  return [ownBackend(), ascendBackend(), rootdBridgeBackend(), rsuBackend(), rootAgentBackend(), rootUiBackend(), rootchanBackend()]
}

export function configuredBackends() {
  return backends().filter((backend) => backend.configured()).map(({ id, label }) => ({ id, label }))
}

/**
 * 通过可用的 root 桥执行一条 Android sh 命令。
 * 返回 { ok, exitCode, output, timedOut, error, backend }，不抛异常。
 */
export async function execRoot(command, options = {}) {
  const text = typeof command === 'string' ? command : ''
  if (text.trim() === '') return fail('empty-command')
  if (text.includes('\0')) return fail('invalid-command')
  if (Buffer.byteLength(text, 'utf8') > 32_000) return fail('command-too-long')

  const timeoutMs = clampTimeout(options.timeoutMs)
  const signal = options.signal
  const all = backends()
  const wanted = options.backend ? all.filter((backend) => backend.id === options.backend) : all
  if (options.backend && wanted.length === 0) return fail('unknown-backend')
  const candidates = wanted.filter((backend) => backend.configured())
  if (candidates.length === 0) return fail('no-bridge')

  let last = null
  for (const backend of candidates) {
    const result = await backend.run(text, { timeoutMs, signal })
    const tagged = { ...result, backend: backend.id }
    if (!canFallback(result)) return tagged
    last = tagged
  }
  return last ?? fail('no-bridge')
}
