# DSH Go 手机 Root 终端

让 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go) 通过已有的本机 Root 桥执行 Android `sh` 命令。插件只注册 `android_root_shell` 工具，不会给手机获取 Root 权限，也没有独立面板。

[稳定版说明](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.2) · [下载插件 v1.0.2](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.2/dsh-go-root-shell-1.0.2.tgz) · [下载可选模块 v1.0.0](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.2/dsh-root-shell-v1.0.0.zip)

> **已知问题：** 部分 `rsu` 调用可能长时间没有结果。如果工具持续转圈，先停止提交新命令，核对手机端操作是否完成。不要重复发送同一条写入命令。开发版的进程隔离方案仍在验证中。

## rsu 客户端源码（MIT）

[客户端实现](lib/rsu.js) · [开发说明](docs/rsu.md) · [模拟桥测试](test/rsu.test.js) · [进程隔离测试](test/isolated.test.js)

`main` 包含重写的 `rsu` 客户端，**不包含第三方 rsu 手机端服务**。仓库随附的 KernelSU / Magisk 模块是另一种通道。新版代码独立解析结束标记、限制输出缓存，并记录子进程退出阶段。上方 v1.0.2 安装包不包含此次重写。

## 安装与升级

| 你的情况 | 需要做什么 |
| --- | --- |
| 已有可用的兼容桥 | 只安装或更新插件，不必刷 ZIP |
| 已有 KernelSU / Magisk，但没有兼容桥 | 安装可选模块 ZIP，重启手机，再安装插件 |
| 手机没有 Root 权限 | 此插件不能单独使用 |

插件包是 **TGZ**，给 DSH 安装；可选模块是 **ZIP**，给 Root 管理器安装。两者独立编号，版本不同是正常的。

在 DSH Go 的插件市场搜索 `dsh-go-root-shell`，或在手机的 DSH Ubuntu 环境中手动安装。以下命令从已下载的 TGZ 所在目录运行，解压目录需要长期保留：

```sh
mkdir -p "$HOME/dsh-plugins/root-shell-1.0.2"
tar -xzf dsh-go-root-shell-1.0.2.tgz -C "$HOME/dsh-plugins/root-shell-1.0.2"
dsh plugin --profile web add "$HOME/dsh-plugins/root-shell-1.0.2/package"
```

保存正在进行的工作，重启 **DSH Go 本机引擎**。只更新插件时不需要重启手机。

## 第一次使用

在对话中发送：

> 请用 android_root_shell 只执行 `id -u`，告诉我输出、退出码和通道名称。

输出第一行 `0` 表示 Android 进程以 Root 身份运行；`exit code: 0` 表示这条命令成功。`channel` 显示实际使用的桥。命令运行在 Android 侧，不继承 Ubuntu 的工作目录和环境变量。

### 工具参数

```json
{
  "command": "id -u",
  "timeoutMs": 5000
}
```

| 参数 | 说明 |
| --- | --- |
| `command` | 必填。Android sh 命令，最多 32,000 个 UTF-8 字节，不允许空命令或 NUL |
| `timeoutMs` | 可选。默认 30,000 毫秒，范围 1,000–50,000。通道初始化和回包可能需要额外时间 |
| `backend` | 可选。省略时自动选择；填入下表的名称时只用指定通道 |

结构化结果包括 `output`、`exitCode`、`timedOut`、`error`、`backend` 和 `durationMs`。输出过长会截断。`exitCode: null` 表示没有可靠的退出码，不等于命令失败或未执行。

## 通道选择

按表格顺序尝试已配置的通道。只有在确认请求尚未发出时（如连接被拒绝）才会自动尝试下一项。认证失败、超时、取消或发送后断线均不会自动重发。

| `backend` | 默认连接位置 |
| --- | --- |
| `dsh-root-shell` | TCP `127.0.0.1:47220`，本仓库提供的可选模块 |
| `ascend` | TCP `127.0.0.1:47777` |
| `dsh-root-bridge` | TCP `127.0.0.1:47913` |
| `rsu` | TCP `127.0.0.1:47219` |
| `rootagent` | HTTP `127.0.0.1:47831` |
| `dsh-go-root-ui` | HTTP `127.0.0.1:7000` |
| `rootchan` | 本地文件信箱 `/dev/shm/rootq` |

只使用可信的桥。不要在聊天、日志或公开 Issue 中粘贴令牌、完整命令输出或设备标识。自定义 RC 桥发送退出码后应关闭连接写端，客户端以响应结束为准。

## 故障排查

| 现象 | 建议 |
| --- | --- |
| 找不到工具 | 核对安装的是当前本机引擎的 `web` 配置，并重启引擎加载插件 |
| `no-bridge` / `ECONNREFUSED` | 检查桥是否已安装、启用和监听。指定了 `backend` 时不会尝试其他桥 |
| `auth-failed` | 核对插件和桥的配对配置，不要把令牌发给 AI |
| `timeout` / `cancelled` / `outcome-unknown` | 先核对手机端结果。停止等待不代表 Android 进程已经停止 |
| 长时间转圈或引擎重启 | 记录发生时间、通道、超时参数和实际等待时长，在 DSH Go 设置 → 诊断中导出诊断包。分享前先脱敏 |

## 版本与测试

- **开发版（未发布）**：通道配置读取、连接和回包解析移入子进程。引擎侧从调度开始计时，预算为 `timeoutMs + 3000` 毫秒；同一插件实例最多并发 4 个子进程。这个预算依赖引擎自身正常调度，不是系统级保证。真机长等待问题尚未确认解决。
- **[v1.0.2](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.2)**：修复 UTF-8 跨包乱码和多位退出码误判，避免断线后重复发送命令。

在 Linux 上开发需要 Node.js 22.19 或更新版本。阻塞测试使用 `mkfifo`，打包可选模块需要 Python 3。

```sh
npm test                    # 模拟桥、分包、取消、超时及文件阻塞
node .github/verify.mjs     # 清单、文件结构及凭据模式检查
npm pack --dry-run          # 核对插件分发内容
npm run pack:module         # 生成可选模块 ZIP
```

模拟测试不等于 Android 真机验证。提交问题时请注明是否可以在不执行实际 Root 命令的情况下复现。

## 许可

[MIT](LICENSE)
