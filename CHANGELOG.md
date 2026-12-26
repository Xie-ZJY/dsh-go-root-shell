# 更新记录

## v1.0.3 · rsu 客户端重写与进程隔离

本次更新重写了 rsu 客户端，将通道操作移入独立子进程，并增加了超时和进程回收诊断。现有 Root 桥和随附模块保持不变。

### 下载与升级

- [DSH Go 插件 v1.0.3（TGZ）](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.3/dsh-go-root-shell-1.0.3.tgz)：更新本机引擎插件。手动安装后保留解压目录，保存工作并重启本机引擎。
- [可选 KernelSU / Magisk 模块 v1.0.0（ZIP）](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/download/v1.0.3/dsh-root-shell-v1.0.0.zip)：本次未变更。它提供 `dsh-root-shell` 桥，不是第三方 rsu 服务端。
- [安装与验证步骤](https://github.com/Xie-ZJY/dsh-go-root-shell/blob/v1.0.3/README.md)

### 主要变化

- 重写 `rsu` 客户端：完整结束行到达即可返回，处理中文跨包和多位退出码；长输出只保留首尾，避免反复扫描全文。
- 通道配置读取、连接和解析在独立子进程中进行。引擎侧从调度开始计时，等待预算为 `timeoutMs + 3000` 毫秒。
- 修复开发版在部分 Node.js 环境下子进程退出后未归还并发名额的问题。每个插件实例最多并发 4 个子进程。
- 新增本地父子进程阶段记录，可区分“收到结果”和“进程已回收”。只记时间和阶段，不保存命令、输出或令牌。详见[诊断说明](https://github.com/Xie-ZJY/dsh-go-root-shell/blob/v1.0.3/docs/rsu.md)。

### 验证与已知问题

26 项自动化测试通过。Android 17 真机使用 `rsu` 验证了 UID 0、分段中文输出、退出码 17、1 秒超时返回 124，以及超时后再次调用成功。三次调用都记录到并发名额释放。

此前触发多个会话无响应的目录查询组合未重新运行，**尚不能确认该问题已彻底解决**。若出现超时或断线，先检查手机端结果，避免重复执行。若多个会话一起停顿，请保留发生时间、最后阶段和重启方式。

[查看完整差异](https://github.com/Xie-ZJY/dsh-go-root-shell/compare/v1.0.2...v1.0.3)

## v1.0.2

修复 TCP 分包造成的中文乱码和退出码误判。请求发出后遇到不明确的失败，不再自动切换通道重放。参见[历史公告](https://github.com/Xie-ZJY/dsh-go-root-shell/releases/tag/v1.0.2)。
