// dsh-go-root-shell —— 给 AI 一个执行 Android sh 的 root 工具。
//
// 插件自己不提权：它连接手机上已经装好的 root 桥，按 channel.js 里的顺序
// 自动探测。没有前端面板，只注册一个工具；工具行在 dsh-go 里默认收起，
// 一轮结束后随其他工具调用一起折进「已完成」摘要，点开再看命令和输出。
import { MAX_TIMEOUT_MS, configuredBackends, backends } from './lib/channel.js'
import { runIsolated } from './lib/isolated.js'

export const name = 'dsh-go-root-shell'
export const inject = ['tools']

const ERROR_TEXT = {
  'no-bridge': '没有找到可用的 root 通道。请先刷入随附的 KernelSU 模块并重启，或安装 Ascend / dsh-root-bridge。',
  'no-token': 'root 通道的 token 文件读不到，重新安装 root 模块或插件。',
  'auth-failed': 'root 通道拒绝了 token，重新安装 root 模块或插件。',
  'empty-command': '命令是空的。',
  'invalid-port': '通道端口配置无效，应为 1–65535 的整数。',
  'invalid-command': '命令里有 NUL 字符。',
  'command-too-long': '命令超过 32 KB。',
  timeout: '等待通道超时，无法确认手机端命令是否结束，请先核对结果。',
  cancelled: '已停止等待，手机端命令可能仍在运行。',
  'runner-failed': '通道子进程异常退出，未自动重试。',
  busy: '通道繁忙，未自动重试。',
  'outcome-unknown': '连接中断或回包不完整，命令可能已执行。未自动重试，请先核对结果。',
  'bridge-offline': 'root 桥没有在运行，检查模块是否启用并重启手机。',
  ECONNREFUSED: 'root 桥没有监听。检查模块是否启用，或重启手机。',
  ENETUNREACH: '连不上 root 桥。',
  'write-failed': '写不进 root 通道的请求目录。',
}

function errorText(code) {
  if (!code) return ''
  return ERROR_TEXT[code] ?? `root 通道出错：${code}`
}

function renderResult(_args, value) {
  const lines = []
  if (value.output) lines.push(value.output.replace(/\n$/, ''))
  else lines.push('(no output)')
  lines.push(`exit code: ${value.exitCode === null ? 'none' : value.exitCode}`)
  if (value.backend) lines.push(`channel: ${value.backend}`)
  if (value.timedOut) lines.push('timed out')
  if (value.error) lines.push(`error: ${errorText(value.error)}`)
  return [{ type: 'text', text: lines.join('\n') }]
}

const TOOL = {
  name: 'android_root_shell',
  host: 'independent',
  description:
    '在手机的 Android 侧以 root 身份执行一条 sh 命令（不是 Ubuntu 的 bash）。'
    + '自动使用已安装的 root 桥：随附的 dsh-root-shell 模块、Ascend、dsh-root-bridge、rsu 等；'
    + '不需要 Shizuku，也不走 App 的 android_shell。'
    + '返回合并后的输出和退出码；等待超时不代表手机端命令已停止。'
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
    const result = await runIsolated(args.command, {
      timeoutMs: args.timeoutMs,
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
  ctx.tools.register(TOOL)
}

export { backends, configuredBackends }
