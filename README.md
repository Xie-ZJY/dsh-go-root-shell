# DSH Go 手机 Root 终端 · v1.0.3

让 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go) 通过手机已有的 Root 桥执行 Android `sh` 命令。插件向 AI 注册 `android_root_shell`，返回输出、退出码、耗时和实际通道。它不提供独立面板，也不负责获取 Root 权限。

**[下载插件 v1.0.3](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.3/dsh-go-root-shell-1.0.3.tgz)** · [中文更新公告](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.3) · [更新记录](CHANGELOG.md) · [rsu 开发说明](docs/rsu.md)

## 安装包

| 手机当前状态 | 安装方式 |
| --- | --- |
| 已在使用 `rsu`、Ascend 或其他兼容桥 | **只更新 TGZ 插件**，不需要刷 ZIP |
| 已有 KernelSU / Magisk，尚无可用桥 | 可先安装[可选模块 v1.0.0](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.3/dsh-root-shell-v1.0.0.zip)，重启手机，再安装插件 |
| 没有 Root 权限 | 单独安装插件无法执行 Root 命令 |

**插件、模块和 rsu 服务是三样东西。** TGZ 安装在 DSH 本机引擎里。ZIP 是本仓库提供的 `dsh-root-shell` 桥，与插件独立编号。第三方 `rsu` 服务不包含在这两个附件中。

## 安装与升级

在 DSH Go 插件市场搜索 `dsh-go-root-shell`，选择安装或更新。也可以从 [GitHub Releases](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.3) 下载 TGZ 手动安装。

在手机的 DSH Ubuntu 环境进入 TGZ 所在目录，运行：

```sh
plugin_dir="$HOME/dsh-plugins/root-shell-1.0.3"
mkdir -p "$plugin_dir" &&
tar -xzf dsh-go-root-shell-1.0.3.tgz -C "$plugin_dir" &&
dsh plugin --profile web add "$plugin_dir/package"
```

从本地目录安装时，请保留解压目录。更新插件后，保存正在进行的工作并重启 DSH Go 本机引擎，使新版代码生效。只更新插件不需要重启手机。

## 确认通道是否可用

向 AI 发送：

> 请用 android_root_shell 只执行 `id -u`，告诉我输出、退出码和实际通道。

预期输出为 `0`（Root 用户），退出码为 `0`（命令成功）。`channel` 显示实际使用的桥。

```json
{
  "command": "id -u",
  "backend": "rsu",
  "timeoutMs": 5000
}
```

| 参数 | 说明 |
| --- | --- |
| `command` | 必填。Android `sh` 命令，不是 Ubuntu Bash；最多 32,000 个 UTF-8 字节，不能包含 NUL |
| `backend` | 可选。指定后只使用该桥；省略时按下表顺序选择 |
| `timeoutMs` | 可选。默认 30,000 毫秒，范围 1,000–50,000。另有启动与收尾预算 |

结构化结果包含 `output`、`exitCode`、`timedOut`、`error`、`backend`、`durationMs`。`exitCode: null` 表示没有拿到可靠的退出码。

## v1.0.3 改了什么

- **重写 rsu 客户端。** 收到完整结束行即返回，不要求对端先断开；分段处理 UTF-8 和多位退出码，长输出保留首尾约 64 KiB。
- **隔离通道操作。** 配置读取、连接和解析移到子进程。每个插件实例最多同时运行 4 个子进程；退出时归还名额，避免多次使用后一直报 `busy`。
- **区分返回与回收。** 本地诊断分别记录父进程、子进程的心跳与阶段。`complete` 表示收到结果，`released` 表示已归还并发名额。

`rsu` 建连最多等待 1.5 秒。父进程从调度开始按 `timeoutMs + 3000` 毫秒停止等待。计时器依赖引擎正常调度，不能保证系统停顿时准点返回。

**验证边界：** Android 17 真机通过 Root 身份、中文分包、非零退出码、超时及超时后恢复测试。此前出现过多个会话同时无响应的情况，原始目录查询组合尚未复测，不能确认该问题已经消失。

## 支持的通道

| `backend` | 默认位置 |
| --- | --- |
| `dsh-root-shell` | TCP `127.0.0.1:47220`，本仓库可选模块 |
| `ascend` | TCP `127.0.0.1:47777` |
| `dsh-root-bridge` | TCP `127.0.0.1:47913` |
| `rsu` | TCP `127.0.0.1:47219` |
| `rootagent` | HTTP `127.0.0.1:47831` |
| `dsh-go-root-ui` | HTTP `127.0.0.1:7000` |
| `rootchan` | 本地文件信箱 `/dev/shm/rootq` |

只有确认请求尚未发出时才自动尝试下一通道。认证失败、超时、取消或发送后断线不会自动重发。

## 出现问题时

| 现象 | 下一步 |
| --- | --- |
| 找不到工具 | 核对当前主机、`web` 配置与启用状态，确认引擎已加载新代码 |
| `no-bridge`、`no-token` 或 `ECONNREFUSED` | 检查对应桥是否已安装、配对并启动；不要把令牌发给 AI |
| `busy` | 等正在运行的调用结束，检查是否出现 `released` |
| `timeout`、`cancelled` 或 `outcome-unknown` | **先核对手机端结果。** 停止等待不等于操作已经撤销，不要直接重复执行写入命令 |
| 多个会话同时卡住 | 停止发新命令，记下时间、通道和是否手动重启；保留诊断后再做其他测试 |

开发诊断默认写入 `$DSH_HOME/root-shell/diagnostics/`，只记录阶段和时间，按槽位覆盖。引擎启动前设置 `DSH_ROOT_SHELL_DIAGNOSTICS=0` 可关闭。对外分享前请自行检查诊断包，去掉设备标识、令牌和私人内容。

## 开发与测试

[rsu 客户端](lib/rsu.js) · [隔离运行器](lib/isolated.js) · [模拟桥测试](test/rsu.test.js) · [故障反馈](https://github.com/Xie-ZJY/dsh-go-root-shell/issues)

Linux、Node.js 22.19 或更新版本；阻塞测试需要 `mkfifo`，可选模块打包需要 Python 3。

```sh
npm test
node .github/verify.mjs
npm pack --dry-run
npm run pack:module
```

模拟测试不需要真实 Root 桥。插件只应连接可信服务。代码采用 [MIT 许可证](LICENSE)。
