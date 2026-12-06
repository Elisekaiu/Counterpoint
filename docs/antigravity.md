# 把 Antigravity 接到复调

复调通过 [Google 官方支持的 ACP](https://antigravity.google/docs/cli/acp/) 启动本机的 Antigravity CLI。你在官方 CLI 登录，复调递任务、收进度和回报。

## 先让它接一件小事

在 macOS 或 Linux 上，从 [Google 官方安装页](https://antigravity.google/docs/getting-started/?tab=cli) 安装。用实际运行复调的系统账户，在项目目录执行：

```sh
agy --version
agy acp --help
mkdir -p "$PWD/data/agy-home"
chmod 700 "$PWD/data/agy-home"
HOME="$PWD/data/agy-home" agy acp --login
npm run start:agy
```

专用登录目录是 `data/agy-home`，做事的目录是 `data/agy-workspace`。如果选了自己的登录目录，登录时的 `HOME` 要和启动时的 `TERMINAL_AGY_HOME` 对上。二进制不在 PATH 时，可用 `TERMINAL_AGY_BIN` 指定路径。

`GET /demo-info` 里的 `agy: "native"` 表示真实账号模式。用[本机接口](api.md)发一句试试：

```text
@Antigravity 用一句话告诉我你收到了什么。
```

开启真实模式后按该账号计量。只试 Codex 时明确写 `@Codex`；两边都登录好，可以运行 `npm run start:agents`。想回到模拟成员，就用 `npm start`。

## 给它一份自己的工作指令

```sh
cp examples/agy-profile.example.json data/agy-profile.json
TERMINAL_AGY_PROFILE="$PWD/data/agy-profile.json" npm run start:agy
```

在 `instructions` 里写目录范围、做事习惯和验收要求。模型留空、`effort` 用 `auto` 时交给官方 CLI 选择；要指定时用账号实际列出的值。修改指令或工具清单后重启，另开工程会话，群里的旧工单仍保留。

## 先开一个只读 MCP

把这一项加进私有配置的 `mcpServers`：

```json
{
  "name": "read_only_example",
  "command": "/absolute/path/to/node",
  "args": ["/absolute/path/to/Counterpoint/examples/read-only-mcp.mjs"]
}
```

用 `command -v node` 找到执行文件，重启后请 Antigravity 调用 `demo_status`。它只返回一句固定文字。工具权限沿用 [官方权限机制](https://antigravity.google/docs/permissions/)；参考接入遇到需交互审批的请求时会拒绝，先从已有权限的只读工具试起。要关闭，就移除该项并重启。

如果在官方 CLI 里管理 MCP 或 Skills，可参阅 [MCP](https://antigravity.google/docs/mcp/?hl=en) 和 [Skills](https://antigravity.google/docs/skills/)；复调运行时用上面这份工程清单选工具。
