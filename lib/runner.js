import { ensureOwnToken, execRoot } from './channel.js'
import { fail } from './reply.js'
import { startTrace } from './diagnostics.js'

const controller = new AbortController()
process.once('disconnect', () => controller.abort())
process.once('message', async ({ command, backend, timeoutMs, slot, started }) => {
  const trace = startTrace(slot, 'worker', started)
  trace('config')
  let result
  try {
    if (!backend || backend === 'dsh-root-shell') ensureOwnToken()
    result = await execRoot(command, { backend, timeoutMs, signal: controller.signal, trace })
  } catch {
    result = fail('outcome-unknown')
  }
  trace(result.error ? 'failed' : 'reply', true)
  if (process.connected) process.send(result, () => { if (process.connected) process.disconnect() })
})
process.send('ready')
