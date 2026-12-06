# 从一张空工作桌开始

先跑 `npm run demo` 看一次交办、停止和续做。准备接自己的工具时，把 `.env.example` 复制成 `.env`，填你会用到的几项。

- **本机入口：** `TERMINAL_PORT` 改端口。想加访问口令，给 `FUDIAO_ACCESS_TOKEN` 填自己生成的至少 24 字符随机值；HTTP Basic Auth 的用户名是 `fudiao`。
- **登录与工程指令：** 按 [Codex](codex.md) 和 [Antigravity](antigravity.md) 手册在各自的工作环境登录。另写自己的工程 profile，只放工程指令和需要的工具。
- **主 Agent：** 给 `FUDIAO_COORDINATOR_TOKEN` 生成一枚单独的令牌，接 [交办和回报](coordinator.md)。
- **渲染和通知：** 配置 [截图与录屏](media.md) 的本机渲染器和 [回报事件](notifications.md) 的本机接收器。

## 额度快见底时

设置 `FUDIAO_QUOTA_FILE` 指向你自己的用量读取器输出。参考 [JSON 样例](../examples/quota.example.json)：`remaining` 填剩余百分比，`at` 填真实采样时间，已知重置时间时填 `resetAt`。用临时文件写完再原子替换。留空时可看演示读数。

选择只提醒，或暂缓新任务。正在做的继续；排队的工作会等新的有效读数回升再放行。实际配置与工作资料保存在你自己机器上。
