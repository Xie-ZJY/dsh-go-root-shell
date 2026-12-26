import { fork } from 'node:child_process'
import { clampTimeout } from './channel.js'
import { fail } from './reply.js'
import { startTrace } from './diagnostics.js'

// 文件系统和桥都可能卡住。计时器必须在引擎侧，且不能等待子进程退出。
const available = [0, 1, 2, 3]
export async function runIsolated(command, { timeoutMs, backend, signal } = {}) {
  if (signal?.aborted) return fail('cancelled')
  if (!available.length) return fail('busy')
  if (Buffer.byteLength(command) > 32_000) return fail('command-too-long')
  const budget = clampTimeout(timeoutMs)
  const slot = available.shift()
  const started = Date.now()
  const trace = startTrace(slot, 'host', started)
  trace('launch')
  return new Promise((resolve) => {
    let child, settled = false, released = false, kill
    const finish = (result) => {
      if (settled) return
      settled = true
      trace(result.timedOut ? 'timeout' : result.error === 'cancelled' ? 'cancelled' : result.error ? 'failed' : 'complete', !child)
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (child?.connected) child.disconnect()
      if (!released && child?.pid && child.exitCode === null && !child.signalCode) {
        // 留出文件信箱清理时间；同步 I/O 挂住时不依赖子进程处理 IPC。
        kill = setTimeout(() => {
          if (released || child.exitCode !== null || child.signalCode) return
          trace('force-stop')
          child.kill('SIGKILL')
          child.unref()
          const check = setTimeout(() => { if (!released) trace('exit-unconfirmed', true) }, 500)
          check.unref()
        }, 300)
      }
      resolve({ backend: backend || null, ...result })
    }
    const cancel = () => finish(fail('cancelled'))
    const failed = () => finish(fail('runner-failed'))
    const timer = setTimeout(() => finish(fail('timeout', { timedOut: true })), budget + 3000)
    try {
      child = fork(new URL('./runner.js', import.meta.url), [], {
        execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      })
    } catch { available.push(slot); failed(); return }
    // 主动断开 IPC 后，有些 Node 版本只发 exit 而不发 close。
    // 两个事件都收到时也只能归还一次；未成功启动时没有 exit。
    const release = () => {
      if (released) return
      released = true
      clearTimeout(kill)
      available.push(slot)
      failed()
      trace('released', true)
    }
    child.once('exit', release)
    child.once('close', release)
    child.on('error', () => child.pid ? failed() : release())
    signal?.addEventListener('abort', cancel, { once: true })
    child.on('message', (msg) => {
      if (settled) return
      if (msg === 'ready') {
        trace('ready')
        child.send({ command, backend, timeoutMs: budget, slot, started }, err => { if (err) failed() })
      } else finish(msg)
    })
  })
}
