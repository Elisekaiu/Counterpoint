# 不开网页也能试复调

`npm run demo` 会完整跑一次无账号、无前端的合成任务。在其中一个工单上暂停，再从保存的任务接上。

如果你要把复调接给自己的客户端，用 `npm start` 启动本地接口，默认在 `http://127.0.0.1:8787`：

```sh
base=http://127.0.0.1:8787
api="$base/api/work/terminal"
curl "$base/"
curl "$api"
curl -X POST "$api" \
  -H "Origin: $base" -H 'Content-Type: application/json' \
  -d '{"id":"first-local-task","text":"@Codex @Antigravity 检查合成样例。"}'
```

- `GET /api/work/terminal`：群消息、工作状态与当前工作卡片。用 `?before=<id>` 往前翻，`?after=<id>` 往后加载。用这个编号可实现滑动预览、关键词筛选和跳回原消息。
- `POST /api/work/terminal/control`：传 `{"action":"stop","lane":"work","jobId":123,"attempt":0}`；继续时改为 `"resume"`。用实际工作台返回的 ID 与尝试编号，避免旧按钮停错任务。
- `GET /api/work/terminal/images/<key>`、`/documents/<key>`、`/videos/<key>`：读取已入库的附件。视频支持 Range，可按范围播放，不必一次把整段载进内存。
- `GET /api/work/terminal/usage`：读取演示额度，或在已配置本机额度来源时读取真实采样。写设置使用同一路由的 POST，包含 `mode`（`off`、`warn`、`hold`）和 1–90 之间的 `agy5h`、`agyWeekly`、`codexWeekly` 阈值。
- 配了可选本机口令时，上述请求用 HTTP Basic Auth，用户名为 `fudiao`。口令填在本机配置。请求使用本机 Host，写操作也带本机 Origin。

各成员的文本报告和引用来自工作群，不要求你的客户端接通私人聊天。代接的官方 CLI 使用各自的专用登录目录。
