# 常见问题

### 我平时在别的地方和 Agent 聊，可以接吗？

可以。同机的聊天运行时或脚本用[主 Agent 接口](coordinator.md)递一份简报，再拿回这份工单的结果。微信是其中一种入口。

### 想换成 Claude Code 怎么办？

建议参考：[-P pipeline · 从零搭一条聊天管线](https://saekisui.github.io/claude-p-pipeline/?v)。

命令参数可以对照 [Claude Code 官方说明](https://code.claude.com/docs/en/headless)。在自己的工作目录里，可以先试：

```sh
claude -p '检查合成样例，只回报结果。' --output-format json
```

再通过 `src/server.mjs` 的 `startDemo({run})` 写一个适配器：交指令、接结果，按需要接 `stream-json` 进度、取消和会话标记。

### VPS 怎么配？

参考环境用 Linux x86-64、Node.js 22 和 Docker Compose，约 8 GB RAM。本机演示用 Node.js 就能跑；接文档装 Python 3 和 Poppler，截图和录屏按[媒体手册](media.md)另启动渲染器。真实成员按各家说明在单独目录里登录。

### PDF 和 Word 能读到什么？

文字 PDF 和 DOCX 会提取正文；扫描 PDF 取开头最多四页，作为图片交给支持图片输入的成员。依赖和具体限制见[附件手册](documents.md)。

### 额度和提醒怎么接？

用量读取器把最新的剩余百分比写到本机文件，复调按[阈值设置](setup.md)提醒或暂缓新任务。正式回报入库后，[完成事件](notifications.md)可以交给自己的 Web Push 服务。手机端的 PWA 订阅和跳转由你自己的客户端配置。
