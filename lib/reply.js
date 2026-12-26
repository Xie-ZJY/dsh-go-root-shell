// RC 桥每个连接只有一条响应；正文也可能包含形似退出码的行。
export function parseReply(text, marker, eof) {
  if (!marker && !eof) return null
  const prefix = marker ? `${marker} ` : '__RC__'
  const at = text.lastIndexOf(prefix)
  if (at < 0) return null
  const tail = text.slice(at + prefix.length)
  if (!eof && !tail.endsWith('\n')) return null
  const match = /^(\d{1,3})(?:\r?\n)?$/.exec(tail)
  if (!match || Number(match[1]) > 255) return null
  const output = text.slice(0, at)
  return { exitCode: Number(match[1]), output: marker ? output.replace(/\n$/, '') : output }
}

// 只在能确认请求尚未发出时切换通道。
export function canFallback(result) {
  return result.exitCode === null && !result.timedOut &&
    ['no-token', 'bridge-offline', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(result.error)
}

const MAX_OUTPUT = 64 * 1024
export function trimOutput(text) {
  const value = String(text ?? '')
  if (value.length <= MAX_OUTPUT) return value
  const half = MAX_OUTPUT / 2
  return `${value.slice(0, half)}\n…[已截断 ${value.length - MAX_OUTPUT} 字符]…\n${value.slice(-half)}`
}

export const fail = (error, extra = {}) => ({
  ok: false,
  exitCode: null,
  output: '',
  timedOut: false,
  error,
  ...extra,
})
