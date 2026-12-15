// dsh-go-root-shell —— 给 AI 一个执行 Android sh 的 root 工具。
//
// 插件自己不提权：它连接手机上已经装好的 root 桥，按 channel.js 里的顺序
// 自动探测。没有前端面板，只注册一个工具，并在 dsh-go 里显示工具结果卡片。
import { execRoot, ensureOwnToken, configuredBackends, backends } from './lib/channel.js'

export const name = 'dsh-go-root-shell'
export const inject = ['tools']

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 50_000
const CARD_LIMIT = 7_600

const ERROR_TEXT = {
  'no-bridge': '没有找到可用的 root 通道。请先刷入随附的 KernelSU 模块并重启，或安装 Ascend / dsh-root-bridge。',
  'no-token': 'root 通道的 token 文件读不到，重新安装 root 模块或插件。',
  'auth-failed': 'root 通道拒绝了 token，重新安装 root 模块或插件。',
  'empty-command': '命令是空的。',
  'invalid-command': '命令里有 NUL 字符。',
  'command-too-long': '命令超过 32 KB。',
  timeout: '命令超时，已尝试结束进程。',
  cancelled: '命令已取消。',
  'bridge-offline': 'root 桥没有在运行，检查模块是否启用并重启手机。',
  ECONNREFUSED: 'root 桥没有监听。检查模块是否启用，或重启手机。',
  ENETUNREACH: '连不上 root 桥。',
  'write-failed': '写不进 root 通道的请求目录。',
}

function clampTimeout(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(1_000, Math.round(value)))
}

function errorText(code) {
  if (!code) return ''
  return ERROR_TEXT[code] ?? `root 通道出错：${code}`
}

function exitLabel(value) {
  if (value.exitCode === null || value.exitCode === undefined) return value.timedOut ? '超时' : '失败'
  return `退出码 ${value.exitCode}`
}

function firstLine(text, max = 120) {
  const line = String(text ?? '').split('\n', 1)[0] ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** 让工具卡保持在 8 KiB 以内；超出时保留头尾，标明截断。 */
function cardText(output) {
  const text = String(output ?? '')
  if (Buffer.byteLength(text, 'utf8') <= CARD_LIMIT) return text
  const head = text.slice(0, Math.floor(CARD_LIMIT / 2) - 200)
  const tail = text.slice(-Math.floor(CARD_LIMIT / 2) + 200)
  return `${head}\n… 中间已省略 …\n${tail}`
}

function cardFor(args, value) {
  const lines = []
  if (value.output) lines.push(cardText(value.output))
  else lines.push('（没有输出）')
  const children = [
    { type: 'text', text: firstLine(args.command), tone: 'muted' },
    { type: 'text', text: lines[0] },
    {
      type: 'keyValue',
      items: [
        ['通道', value.backend || '无'],
        ['耗时', `${value.durationMs ?? 0} ms`],
      ],
    },
  ]
  if (value.error) {
    children.unshift({ type: 'callout', text: errorText(value.error), tone: 'bad' })
  } else if (value.timedOut) {
    children.unshift({ type: 'callout', text: '命令超时，已尝试结束进程。', tone: 'warn' })
  }
  const view = {
    type: 'stack',
    title: `Android root · ${exitLabel(value)}`,
    children,
  }
  return view
}

function renderResult(_args, value) {
  const lines = []
  if (value.output) lines.push(value.output.replace(/\n$/, ''))
  else lines.push('(no output)')
  lines.push(`exit code: ${value.exitCode === null ? 'none' : value.exitCode}`)
  if (value.backend) lines.push(`channel: ${value.backend}`)
  if (value.timedOut) lines.push('timed out')
  if (value.error) lines.push(`error: ${value.error}`)
  return [{ type: 'text', text: lines.join('\n') }]
}

const TOOL = {
  name: 'android_root_shell',
  host: 'independent',
  description:
    '在手机的 Android 侧以 root 身份执行一条 sh 命令（不是 Ubuntu 的 bash）。'
    + '自动使用已安装的 root 桥：随附的 dsh-root-shell 模块、Ascend、dsh-root-bridge、rsu 等；'
    + '不需要 Shizuku，也不走 App 的 android_shell。'
    + '返回合并后的输出和退出码；命令由 Android 侧 timeout 包装，超时会结束进程。'
    + '输出超过 64 KB 时截断。适合文件、系统、dumpsys、logcat 等；部分 ROM 上 pm/am/settings 可能被限制。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      command: {
        type: 'string',
        description: '完整的 Android sh 命令，不能为空，最多 32 KB。',
      },
      timeoutMs: {
        type: 'number',
        description: '超时毫秒数，1000–50000，默认 30000。',
      },
      backend: {
        type: 'string',
        description: '可选：只使用指定通道（dsh-root-shell、ascend、dsh-root-bridge、rsu、rootagent、dsh-go-root-ui、rootchan），一般不用填。',
      },
    },
    required: ['command'],
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        output: { type: 'string' },
        exitCode: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
        timedOut: { type: 'boolean' },
        error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        backend: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        durationMs: { type: 'integer' },
      },
      required: ['output', 'exitCode', 'timedOut', 'error', 'backend', 'durationMs'],
    },
    render: renderResult,
    presentationMeta: (args, value) => {
      try {
        const view = cardFor(args, value)
        const text = JSON.stringify(view)
        return Buffer.byteLength(text, 'utf8') < 8_000 ? { 'dsh-go/view': view } : {}
      } catch {
        return {}
      }
    },
  },
  timeoutMs: MAX_TIMEOUT_MS + 15_000,
  async execute(args, exec) {
    if (typeof args?.command !== 'string') {
      return { output: '', exitCode: null, timedOut: false, error: 'empty-command', backend: null, durationMs: 0 }
    }
    if (args.backend !== undefined && typeof args.backend !== 'string') {
      return { output: '', exitCode: null, timedOut: false, error: 'invalid-backend', backend: null, durationMs: 0 }
    }
    const started = Date.now()
    const result = await execRoot(args.command, {
      timeoutMs: clampTimeout(args.timeoutMs),
      signal: exec?.signal,
      backend: args.backend,
    })
    return {
      output: result.output,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      error: result.error,
      backend: result.backend ?? null,
      durationMs: Date.now() - started,
    }
  },
  presentCall(args) {
    return {
      card: 'terminal',
      title: args.command,
      description: '通过手机的 root 桥执行 Android sh',
    }
  },
}

export function apply(ctx) {
  // 给随附模块准备 token。模块只监听 127.0.0.1，并校验这个 token。
  ensureOwnToken()
  ctx.tools.register(TOOL)
}

export { backends, configuredBackends }
