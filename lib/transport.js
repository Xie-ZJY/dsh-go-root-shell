import { fail, parseReply, trimOutput } from './reply.js'

export function tcpExec(connect, { port, host = '127.0.0.1', payload, marker, timeoutMs, signal }) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(fail('cancelled'))
    if (!Number.isInteger(port) || port < 1 || port > 65535) return resolve(fail('invalid-port'))
    const sock = connect({ host, port })
    let buffer = ''
    let settled = false
    let hostTimer

    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(hostTimer)
      signal?.removeEventListener?.('abort', onAbort)
      try { sock.destroy() } catch { /* ignore */ }
      resolve(result)
    }
    const onAbort = () => finish(fail('cancelled', { output: trimOutput(buffer) }))
    const done = (parsed, error = null) => finish({
      ok: parsed.exitCode === 0 && error === null,
      exitCode: parsed.exitCode,
      output: trimOutput(parsed.output),
      timedOut: parsed.exitCode === 124,
      error,
    })

    signal?.addEventListener?.('abort', onAbort, { once: true })

    hostTimer = setTimeout(() => {
      finish(fail('timeout', { output: trimOutput(buffer), timedOut: true }))
    }, timeoutMs + 8_000)
    hostTimer.unref?.()
    let sent = false
    sock.setEncoding('utf8')
    sock.on('connect', () => { sent = true; sock.end(payload) })
    sock.on('data', (chunk) => {
      buffer += chunk
      if (buffer.length > 4 * 1024 * 1024) buffer = buffer.slice(-2 * 1024 * 1024)
      const parsed = parseReply(buffer, marker, false)
      if (parsed) done(parsed)
    })
    sock.on('end', () => {
      const parsed = parseReply(buffer, marker, true)
      if (parsed) done(parsed)
    })
    sock.on('error', (error) => {
      finish(fail(sent ? 'outcome-unknown' : error?.code || 'socket-error', { output: trimOutput(buffer) }))
    })
    sock.on('close', () => {
      if (settled) return
      if (buffer.trim() === 'AUTH_FAIL') finish(fail('auth-failed'))
      else finish(fail('outcome-unknown', { output: trimOutput(buffer) }))
    })
  })
}

export async function postReply(url, request, signal, deadlineMs, decode, send = fetch) {
  const deadline = AbortSignal.timeout(deadlineMs)
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    const response = await send(url, { ...request, method: 'POST', signal: combined, redirect: 'error' })
    const text = await response.text()
    if (response.status === 401) return fail('auth-failed')
    if (response.status === 429) return fail('busy')
    if (!response.ok) return fail(`http-${response.status}`, { output: trimOutput(text) })
    return decode(text, response)
  } catch (error) {
    if (signal?.aborted) return fail('cancelled')
    if (deadline.aborted) return fail('timeout', { timedOut: true })
    if (error?.cause?.syscall === 'connect') return fail(error.cause.code || 'connect-failed')
    return fail('outcome-unknown')
  }
}
