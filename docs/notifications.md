# 接到自己的任务提醒

Codex 或 Antigravity 交回正式报告后，复调会把一条完成事件交给你指定的本机接收器。

## 配置接收器

```dotenv
FUDIAO_REPORT_WEBHOOK_URL=http://127.0.0.1:8789/fudiao-reports
FUDIAO_REPORT_WEBHOOK_TOKEN=
```

地址填 `127.0.0.1` 或 `[::1]` 的 HTTP 端口和路径。接收器和复调在同一个网络空间；放进 Docker 时，安排接收器从容器内的回环地址可达。令牌可选；设置后，接收器校验相同的 Bearer 值。

收到的是：

- `type`：`fudiao.report.completed`
- `eventId`：稳定的事件编号，可用来去重
- `agent` 和 `reportId`：成员名称和报告编号
- `title` 与 `body`：简短的完成提醒

事件只在正式回报保存后发送，内容适合做锁屏提醒。接收器可先用 HTTP 2xx 收下事件，再异步发通知；复调给本机投递一次、最多等 2.5 秒。报告本身照常保存，按设备补发由接收器负责。

要在手机 PWA 收到提醒，让接收器把事件交给自己的 Web Push 服务，再配置浏览器订阅、Service Worker 和点击后的跳转。
