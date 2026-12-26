# dsh-go-root-shell

给 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go) 的 AI 一个执行 Android `sh` 的 root 工具。
插件只注册一个工具 `android_root_shell`，没有胶囊、面板或设置页。

## v1.0.2 更新说明

[发布公告](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.2) · [下载插件 v1.0.2（TGZ）](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.2/dsh-go-root-shell-1.0.2.tgz) · [下载可选模块 v1.0.0（ZIP）](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.2/dsh-root-shell-v1.0.0.zip)

**已有可用的 root 桥？只更新插件即可，不用重刷模块或重启手机。** 插件和模块分别编号，ZIP 仍是 v1.0.0，并非下载错了版本。

- **避免重复执行**：请求发出后断线，不再换通道重发。看到“命令可能已执行”时，先核对操作结果。
- **修复中文乱码和退出码误判**：TCP 分包不会再拆坏中文字符，也不会把 `124` 的首位 `1` 当作完整退出码。
- **改进错误提示**：无效 TCP 端口会直接报错；HTTP 请求不再自动跟随重定向。

### 从旧版升级

1. 更新当前主机的插件。手动安装时，解压上方 TGZ，用其中的 `package/` 目录作为下方安装命令的参数。不要把 TGZ 当作刷机包。
2. 保存正在进行的工作，重启 DSH Go 本机引擎，让已加载的旧代码退出。
3. 让 AI 通过 `android_root_shell` 执行只读检查 `id -u; printf '中文正常\n'`。预期输出为 `0` 和 `中文正常`，退出码为 `0`。查看 `channel` 确认实际使用的桥。

Android 17 真机复测：重启引擎后，`rsu` 通道能正确显示分段发送的“中”，并返回指定退出码 `17`。这次测试未覆盖全部通道。

## 它做什么

AI 需要时调用：

```text
android_root_shell({ command: "id" })
```

返回合并后的输出、退出码、是否超时和实际使用的通道。命令在手机的 Android 侧以 root 执行，
不是 Ubuntu 的 bash，不继承 Ubuntu 的工作目录和环境。

## 安装

已有兼容桥可跳过第 1 步。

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
