import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// 每个槽独立保留父/子进程的最近状态。只允许固定阶段名，禁止记录请求及响应。
const stages = new Set(['launch', 'ready', 'config', 'dispatch', 'connecting',
  'waiting', 'receiving', 'reply', 'timeout', 'cancelled', 'failed', 'complete',
  'force-stop', 'exit-unconfirmed', 'released'])

export function startTrace(slot, side, started) {
  if (process.env.DSH_ROOT_SHELL_DIAGNOSTICS === '0') return () => {}
  const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'root-shell', 'diagnostics')
  const file = join(dir, `${slot}-${side}.json`)
  const history = []
  let writing = false, pending = false, stopped = false
  async function flush() {
    if (writing) { pending = true; return }
    writing = true
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      do {
        pending = false
        const json = JSON.stringify({ started, heartbeat: Date.now(), history })
        await writeFile(file, json + '\n', { mode: 0o600 })
      } while (pending)
    } catch { /* 诊断失败不得影响命令 */ }
    finally { writing = false }
  }
  const interval = setInterval(flush, 1500)
  interval.unref()
  return (stage, final = false) => {
    if (stopped || !stages.has(stage)) return
    if (final) { stopped = true; clearInterval(interval) }
    if (history.at(-1)?.stage !== stage) history.push({ stage, at: Date.now() })
    if (history.length > 24) history.shift()
    void flush()
  }
}
