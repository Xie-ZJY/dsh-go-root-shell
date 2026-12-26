// rsu 是带随机结束行的流协议，不依赖对端关闭连接，也不共享 RC 桥的解析器。
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { connect } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import { fail } from './reply.js'

const LIMIT = 64 * 1024
const TAIL = LIMIT / 2 + 128

// 只保存首段和循环尾段。每次只检查最末 64 字节，不反复扫描完整输出。
export function rsuResponse(marker) {
  const first = Buffer.alloc(LIMIT / 2)
  const ring = Buffer.alloc(TAIL)
  let count = 0
  function last(n) {
    const size = Math.min(n, count, TAIL)
    const start = (count - size) % TAIL
    if (start + size <= TAIL) return ring.subarray(start, start + size)
    return Buffer.concat([ring.subarray(start), ring.subarray(0, start + size - TAIL)])
  }
  function output(drop = 0) {
    const length = count - drop
    if (length <= first.length) return first.toString('utf8', 0, length)
    const n = Math.min(length - first.length, LIMIT / 2)
    const end = last(n + drop).subarray(0, n)
    if (length <= LIMIT) return Buffer.concat([first, end]).toString('utf8')
    const head = new StringDecoder('utf8').write(first)
    let i = 0
    while ((end[i] & 0xc0) === 0x80) i++
    return `${head}\n…[输出已截断]…\n${end.toString('utf8', i)}`
  }
  function push(chunk, eof = false) {
    if (count < first.length) chunk.copy(first, count)
    const part = chunk.subarray(-TAIL)
    count += chunk.length
    const offset = (count - part.length) % TAIL
    const copied = part.copy(ring, offset)
    if (copied < part.length) part.copy(ring, 0, copied)
    if (!eof && chunk.at(-1) !== 10) return null
    const tail = last(64).toString('latin1')
    const at = tail.lastIndexOf(`${marker} `)
    if (at < 0) return null
    const digits = tail.slice(at + marker.length + 1)
    if (!/^\d{1,3}(?:\r?\n)?$/.test(digits) || Number(digits) > 255) return null
    const exitCode = Number(digits)
    const drop = tail.length - at + (tail[at - 1] === '\n' ? 1 : 0)
    return { ok: exitCode === 0, output: output(drop), exitCode, timedOut: exitCode === 124, error: null }
  }
  return { push, output }
}

async function loadToken(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size < 1 || info.size > 4096) return null
    const data = Buffer.alloc(info.size)
    const { bytesRead } = await file.read(data, 0, data.length, 0)
    const text = data.toString('utf8').trim()
    return bytesRead === info.size && text && !/[\r\n\0]/.test(text) ? text : null
  } finally { await file.close() }
}

export async function runRsu({ tokenFile, port, wrapped, signal, trace, timeoutMs }) {
  if (signal?.aborted) return fail('cancelled')
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fail('invalid-port')
  const token = await loadToken(tokenFile).catch(() => null)
  if (signal?.aborted) return fail('cancelled')
  if (!token) return fail('no-token')
  const marker = `__RSU_DONE_${randomBytes(8).toString('hex')}__`
  const response = rsuResponse(marker)
  const payload = `${token}\n${wrapped} 2>&1\n__ds_rc=$?\necho\necho "${marker} $__ds_rc"\n`
  return new Promise(resolve => {
    trace?.('connecting')
    const socket = connect({ host: '127.0.0.1', port })
    let finished = false, sent = false, receiving = false
    function finish(result) {
      if (finished) return
      finished = true
      clearTimeout(connectTimer)
      clearTimeout(deadline)
      signal?.removeEventListener('abort', cancel)
      socket.destroy()
      resolve(result)
    }
    const cancel = () => finish(fail('cancelled', { output: response.output() }))
    const expired = () => finish(fail('timeout', { timedOut: true, output: response.output() }))
    const connectTimer = setTimeout(expired, 1500)
    const deadline = setTimeout(expired, timeoutMs + 2500)
    signal?.addEventListener('abort', cancel, { once: true })
    socket.once('connect', () => {
      if (finished) return
      clearTimeout(connectTimer)
      sent = true
      socket.end(payload)
      trace?.('waiting')
    })
    socket.on('data', chunk => {
      if (finished) return
      if (!receiving) { receiving = true; trace?.('receiving') }
      const result = response.push(chunk)
      if (result) finish(result)
    })
    socket.once('end', () => {
      if (finished) return
      const result = response.push(Buffer.alloc(0), true)
      if (result) return finish(result)
      const output = response.output()
      finish(output.trim() === 'AUTH_FAIL' ? fail('auth-failed') : fail('outcome-unknown', { output }))
    })
    socket.once('error', err => finish(fail(sent ? 'outcome-unknown' : err.code || 'socket-error', { output: response.output() })))
    socket.once('close', () => { if (!finished) finish(fail('outcome-unknown', { output: response.output() })) })
  })
}
