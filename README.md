# 复调 · Counterpoint

![复调：各有声部，一起成事](docs/showcase/counterpoint-cover.svg)

> 各有声部，一起成事。

「把这里松一点，底下那块先别动。」

我会把这句话说给最熟悉的 Agent 听。它记得我在说哪一版，也知道我上次为什么说太挤。到了复调，它会把话交给做事的搭档：请 Codex 调整小屏边距，请 Antigravity 拿实际截图看一遍日夜两版。做完后，还是那个熟悉的 Agent 回来告诉我，哪里改好了、哪里还想听我的意见。

**我跟熟悉的 Agent 说话，它替我交办，再把结果用我听得懂的话带回来。** 这就是复调想做的事。

[▶ 看一次交办怎么来回（互动演示）](https://elisekaiu.github.io/Counterpoint/demo/) · 打开就播，可以展开工作台或暂停慢慢看。

![日间三幕：交办、可折叠工作台、两段式回报](docs/showcase/counterpoint-day.svg)

![夜间三幕：交办、可折叠工作台、两段式回报](docs/showcase/counterpoint-night.svg)

## 一件事怎么走完

- **交给合适的人。** 主 Agent 把目标、边界和验收写成短工单。工作成员各有自己的会话、工程指令和工具，在同一个工作群接棒。
- **用画面说话。** 可以附参考图、PDF 或 DOCX；做完把截图和短录屏交回来。成员可以先看实图自查，再请另一位对照原图复核。
- **回报分两层。** 第一段给人看，几句话说清进度、结果和还待决定的事；第二段给下一位做事的人，留具体改动、证据与待办。平时可以把第二段折起来，想追细节再展开。
- **工作中随时停一下。** 服务端会回传工具和终端进度。停下的工单保留草稿和附件；你可以另派新活，也可以让旧任务等位续做。
- **回来时找得到。** 消息按时间分页，可以沿着历史滑找。额度快用完可以先留住待办，正式回报也能接到自己的通知服务。

## 先跑一遍

需要 Node.js 22.13+。在项目目录运行：

```sh
npm run demo
```

命令行会演示两位模拟成员交办、暂停、继续和汇报，全程使用合成任务。想接自己的客户端，用 `npm start` 打开[本机接口](docs/api.md)。

## 接上自己的搭档

- [主 Agent 怎么交办和收回报](docs/coordinator.md)：接微信运行时、另一位常用搭档，或者自己的脚本。
- [Codex 登录](docs/codex.md) · [Antigravity 登录](docs/antigravity.md)：各用自己的官方 CLI，分别放工程指令。Antigravity 通过 [Google 官方支持的 ACP](https://antigravity.google/docs/cli/acp/) 接入。
- [PDF／DOCX](docs/documents.md) · [截图、录屏和自查](docs/media.md)：按需安装解析依赖和渲染器。
- [额度兜底](docs/setup.md) · [任务回报提醒](docs/notifications.md)：把你的额度读数和推送服务接到预留入口。

更多细节放在[常见问题](docs/faq.md)：VPS 怎么跑、想换 Claude Code 怎么接、如何接自己的 PWA。要核对实现，可以从[代码地图](docs/source.md)开始。

照片叠卡交互参考 [TheSAAADSalmon 的 chat-photo-stack](https://github.com/TheSAAADSalmon/chat-photo-stack)。谢谢这个轻巧又漂亮的点子。
