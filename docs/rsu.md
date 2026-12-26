# rsu 客户端开发说明

本目录说明 DSH Go 插件中的 Node.js 客户端。代码遵循仓库的 [MIT 许可证](../LICENSE)。它依赖手机上已有的兼容服务，不能单独获取 Root 权限。仓库的 `module/` 是 `dsh-root-shell` 模块，不是 rsu 服务端。

## 本地验证

在 Linux 上使用 Node.js 22.19 或更新版本，从仓库根目录运行。客户端只用 Node.js 内置模块，不需要连接手机、刷入模块或提供真实凭据。

```sh
node --test test/rsu.test.js
node --test test/isolated.test.js test/diagnostics.test.js
npm test
```

测试使用回环地址上的临时服务和虚拟凭据。测试服务只返回预设结果，不执行收到的文本。文件阻塞用例另需 `mkfifo`。

## 从哪里读起

| 文件 | 职责 |
| --- | --- |
| [rsu.js](../lib/rsu.js) | 校验本地配置、建立连接、解析分段回包、限制缓存和处理取消 |
| [channel.js](../lib/channel.js) | 选择通道、校验命令并传递超时预算 |
| [isolated.js](../lib/isolated.js) / [runner.js](../lib/runner.js) | 管理子进程与 IPC，限制并发，区分收到结果和完成回收 |
| [diagnostics.js](../lib/diagnostics.js) | 分别记录父、子进程的阶段与心跳 |

客户端等待当前请求对应的完整结束行，不依赖服务端关闭连接。输出最多保留约 64 KiB 的正文，超限时保留头尾。请求发出后，如果连接中断且没有完整结果，返回 `outcome-unknown`，不自动换通道重发。

连接等待上限为 1.5 秒；客户端回包计时为 `timeoutMs + 2500` 毫秒，父进程从调度开始按 `timeoutMs + 3000` 毫秒停止等待。计时器依赖运行时正常调度。停止等待并不保证手机端进程已停止。

## 诊断与隐私

开发版默认在 `$DSH_HOME/root-shell/diagnostics/` 下按四个并发槽位循环覆盖记录；未设 `DSH_HOME` 时使用 `~/.dsh`。启动引擎前设置 `DSH_ROOT_SHELL_DIAGNOSTICS=0` 可关闭记录。记录只包含开始时间、心跳时间和预设阶段，不写入命令、输出或令牌。

- 同一槽的 `host` 和 `worker` 必须先比对 `started`，不同时间的记录不能拼成一次请求。
- `waiting` 表示客户端已提交请求，`receiving` 表示收到数据，`reply` 表示已解析回包。
- `complete` 表示父进程收到了无通道错误的结果，不代表命令退出码一定是 0。`released` 才表示子进程占用的并发名额已释放。
- `force-stop` 表示尝试强制结束本地子进程，`exit-unconfirmed` 表示暂时未收到退出事件。诊断是尽力写入的快照，不是崩溃堆栈。

如果多个会话同时无响应，请记录时间、最后阶段、引擎版本及是否手动重启。不要重复提交可能有副作用的操作。模拟桥测试不能证明 Android 真机长时间无响应的问题已解决。
