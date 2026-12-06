# 代码从哪儿看

- **交办和收回报：** [coordinator.mjs](../src/coordinator.mjs) 管工单和查回报，[coordinator-bridge.mjs](../examples/coordinator-bridge.mjs) 是主 Agent 可运行的例子。
- **回报和交接分层：** [terminal-report.mjs](../src/terminal-report.mjs) 解析两段，[split-report.mjs](../examples/split-report.mjs) 演示给人看和给搭档看的各一份。
- **读附件：** [local-document-decoder.mjs](../src/local-document-decoder.mjs) 抽取 PDF／DOCX；[文档测试](../test/local-documents.test.mjs) 会创建合成文件并实际读取。
- **工作台、暂停和续做：** [terminal-room.mjs](../src/terminal-room.mjs) 管状态和保存点；两位成员分别通过 [Codex](../src/codex-reference.mjs) 和 [Antigravity](../src/agy-reference.mjs) 适配器工作。
- **媒体和资源释放：** [renderer/](../renderer/) 是独立截图／录屏服务，[fudiao-capture-runner.mjs](../src/fudiao-capture-runner.mjs) 收集交付、选做自查、清理临时目录。
- **额度与通知：** [quota-guard.mjs](../src/quota-guard.mjs) 按有效读数保护队列；[report-notifier.mjs](../src/report-notifier.mjs) 在正式回报入库后发送完成事件。两者都有本机配置入口。
- **演示与测试：** `npm run demo`；`npm test`。需要解析器的测试会在安装相应依赖后运行。
