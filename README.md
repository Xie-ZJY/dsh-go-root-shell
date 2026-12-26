# dsh-go-root-shell

给 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go) 的 AI 一个执行 Android `sh` 的 root 工具。
插件只注册一个工具 `android_root_shell`，没有胶囊、面板或设置页。

## 它做什么

AI 需要时调用：

```text
android_root_shell({ command: "id" })
```

返回合并后的输出、退出码、是否超时和实际使用的通道。命令在手机的 Android 侧以 root 执行，
不是 Ubuntu 的 bash，不继承 Ubuntu 的工作目录和环境。

## 安装

两步，装完就能用：

1. **root 桥**：刷入随附的 KernelSU / Magisk 模块（`module/`，或从 Releases 下载 zip），重启手机。
   模块在 Android 侧监听 `127.0.0.1:47220`，token 在 App 私有目录
   `~/.dsh/root-shell/token`，由插件首次启动时自动生成。
2. **插件**：在 DSH Go 设置 › 插件 › 插件市场搜索 `dsh-go-root-shell` 安装；本机也可以用
   `dsh plugin --profile web add <目录>`。

只想用别的 root 桥也可以：插件会自动识别已安装的 Ascend、dsh-root-bridge、rsu、
RootAgent、dsh-go-root-ui 和 dshgo-rootchan，不强制刷随附模块。

## 通道优先级

从插件 v1.0.2 起，仅在请求尚未发出（例如连接被拒绝）时自动切换通道。
发送后断线或回包不完整时，命令可能已经执行，请先核对结果再决定是否重试。
RC 协议以连接结束为响应边界，桥发送退出码后应关闭写端。

| 通道 | 地址 / 位置 | token |
|---|---|---|
| dsh-root-shell 模块 | `127.0.0.1:47220` | `$DSH_HOME/root-shell/token` |
| Ascend | `127.0.0.1:47777` | `~/.ascend/token` |
| dsh-root-bridge | `127.0.0.1:47913` | `$DSH_HOME/rootd/token` |
| rsu | `127.0.0.1:47219` | `/sdcard/Download/DSH-Go/rsu.token` |
| RootAgent | `http://127.0.0.1:47831` | `$DSH_HOME/rootagent-token` |
| dsh-go-root-ui | `http://127.0.0.1:7000` | `/usr/local/etc/dshgo.token` |
| dshgo-rootchan | `/dev/shm/rootq` | 无（文件信箱） |

token 只在本地读取并发送给 `127.0.0.1`，不会写进日志或返回给模型。

## 参数

| 参数 | 说明 |
|---|---|
| `command` | 完整的 Android sh 命令，必填，最多 32 KB |
| `timeoutMs` | 1000–50000，默认 30000；Android 侧用 `timeout` 包装 |
| `backend` | 可选，强制使用某个通道 |

输出上限 64 KiB，超出保留头尾并标明截断。

## 安全

- root 桥只监听 `127.0.0.1`，每次连接校验 token。
- 插件本身不提权，也不执行任何提权操作。
- 命令以 root 执行，权限等同 root；只在自己信任的手机上使用。
- 随附模块没有后台任务，空闲时不轮询。

## 开发

```sh
npm test                      # 单元测试
npm run pack:module           # 生成 dist/dsh-root-shell-v1.0.0.zip
node .github/verify.mjs       # 清单、凭据扫描与加载检查
```

## 许可

MIT
