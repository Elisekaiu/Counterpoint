# 让 Codex 来复调帮忙

先用默认演示看看工作群就好；只有明确开启真实 Codex 后，发给它的任务才会经过你自己的账号。没点名的消息可能发给两位成员，只想试另一位时请明确点名。

## 1. 安装官方 CLI 并给复调单独登录

从官方 [Codex CLI 安装说明](https://developers.openai.com/codex/cli/) 安装。复调用的是原版 CLI 的 [Codex App Server 接口](https://developers.openai.com/codex/app-server/)。在 macOS 或 Linux 上，用自己的账号为复调建立工程会话。Windows 可以先跑命令行演示。

在复调目录、用以后实际启动服务的同一个系统用户执行：

```sh
codex --version
codex app-server --help
mkdir -p "$PWD/data/codex-home"
chmod 700 "$PWD/data/codex-home"
HOME="$PWD/data/codex-home" CODEX_HOME="$PWD/data/codex-home" \
  codex login -c 'cli_auth_credentials_store="file"'
```

按 [官方账号登录说明](https://developers.openai.com/codex/auth/) 完成认证；没有浏览器的环境可检查 `codex login --help` 是否支持设备登录。使用 API 密钥时，也走官方登录命令，不把密钥写进复调配置、仓库或群聊。服务不会继承你终端里现成的 `OPENAI_API_KEY`；专用账户资料由自己保管，别提交 `data/`。若使用自定义数据目录，请把上面的路径改成同一个数据目录里的 `codex-home`。更新、备份或迁移时，不要随源码公开登录目录。

## 2. 启动后发一条小任务

```sh
npm run start:codex
```

确认 `GET /demo-info` 里的 `codex` 为 `native`，再通过 [本机接口](api.md) 发：

```text
@Codex 回我一句说收到了。先不调用工具，也不要读写文件。
```

跑这一步可能使用自己的账号额度。也可以用临时目录只跑 `npm test`，测试是模拟的，不会访问模型。退出后再跑 `npm start` 就回到两位都模拟的空间。

- 找不到程序：在同一个系统用户下运行 `codex --version`，或启动时指定 `TERMINAL_CODEX_BIN=/absolute/path/to/codex`。登录和运行都用同一个可执行文件。
- 登录后仍报错：核对 `HOME`、`CODEX_HOME` 和复调数据目录是否一致，必要时在同样的两个环境变量下运行 `codex login status`。不要把个人登录目录整份复制进项目。
- 恢复失败：已保存的会话只能由原来的专用目录恢复，旧草稿和工作群记录仍在。别覆盖个人数据；改用新的工作配置会另开一个工程会话范围。

## 3. 放入工程指令（可选）

在 `data/codex-profile.json` 新建一份只属于这个工作区的简短配置：

```json
{
  "model": "",
  "effort": "auto",
  "instructions": "只做工作群派来的任务。改动要小，验证后回报，未经确认不部署。"
}
```

```sh
TERMINAL_CODEX_PROFILE="$PWD/data/codex-profile.json" npm run start:codex
```

模型留空使用官方默认。明确指定时，填自己账户实际有权使用的模型。工作指令来自这份 JSON。项目目录默认是 `data/codex-workspace`，使用官方工作区写入沙箱；命令网络默认关闭。要进一步缩小文件范围，可以用单独的系统账户或受限容器。

复调会用标准输入输出连 App Server，保持独立工作线程，显示一部分工具状态；点停会发原生取消请求。续做能带回保存的工作线程、工单和草稿，不会重新执行被打断的命令。
