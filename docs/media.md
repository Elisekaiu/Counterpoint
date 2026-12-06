# 把画面发回工作群

复调允许真实成员把自己交付的图和短录屏，连同回报一起留在群里。可通过媒体接口回看；也可以叫另一位拿着实际画面来复核，不用只靠一句「看起来没问题」。

## 已经有图或视频？不用装渲染器

运行真实账号模式时，成员每轮会收到一个**新建的临时交付目录**。把需要交付的 PNG、JPEG、WebP 或 MP4 放进去，再正常提交回报即可。图片最多 4 张，每张 4 MiB、合计 10 MiB；视频限 1 段、16 MiB。复调只拿这个目录里明确交付的文件，不会遍搜电脑、读取登录目录或挪用旧附件。

想请另一位看画面，点名并写上群里的预览编号，例如：`@Antigravity 复核预览 #42，重点看小屏边距。` 图片可以随任务交给支持图像输入的成员。视频可在群里回看，但不承诺每个模型都能直接逐帧看懂；要复核具体画面，最好同时交一张静态图。

## 想让成员自己截网页、录操作？开渲染器

这部分随仓库打包，默认不开。需要 **Linux 主机和 Docker Compose**；复调的 Node 服务在同一主机直接运行。容器和 Node 只共享一个短路径下的私有套接字目录，不共享模型登录状态、工程目录或 Token。纯演示模式、已有图片或 MP4 不需要这一步。

在仓库根目录，同一个 shell 执行：

```sh
umask 077
export FUDIAO_RENDER_SOCKET_DIR="$(mktemp -d /tmp/fudiao-render.XXXXXX)"
export FUDIAO_RENDER_UID="$(id -u)"
export FUDIAO_RENDER_GID="$(id -g)"
docker compose -f renderer/compose.yaml up --build -d
docker compose -f renderer/compose.yaml ps
```

等渲染器显示健康，再用同一 shell 启动复调的真实账号模式。另开 shell 时要复用上面的目录、UID 和 GID。把目录权限保持为 0700。首次构建会下载 Chromium、FFmpeg 和字体；运行中的渲染容器没有外网网络，也没有对外监听端口。若 Docker 环境无法共享套接字，成员仍可直接交已有的媒体文件。

不再使用时，先退出复调，再执行：

```sh
docker compose -f renderer/compose.yaml down
```

## 给成员一个能看见的页面

让成员在自己的工作区里用构建好的静态页面和本地素材，把下面的 `capture.json` 写进本轮交付目录。JS 逻辑可以运行，但外部请求不会加载；依赖的字体、脚本和图片请放在工作区。

```json
{
  "root": "my-site/dist",
  "pages": [
    {"path":"index.html","theme":"light","ready":"main"},
    {"path":"index.html","theme":"dark","ready":"main"}
  ],
  "record": {
    "path": "index.html",
    "theme": "light",
    "steps": [{"wait":600},{"click":"button"},{"wait":900}]
  },
  "width": 390,
  "height": 844,
  "scale": 1
}
```

`root` 必须在当前成员的工作区内；省略时就是本轮交付目录。`pages` 和 `record` 可二选一或一起交。录屏操作只接受限定的点击、拖动、按键和等待，操作预算不超过 75 秒。请用虚构测试数据，不拍密码、真实账号或你的私人页面。

## 自查、资源与留存

设置 `FUDIAO_SELF_REVIEW=1` 启动真实账号模式时，如果渲染器成功回传截图，复调会把**实际截图**送回同一成员再做一次简短检查。它会收到“不改文件、不运行命令”的明确复核指令，这轮调用会依账号计量，按需打开即可。复核没完成会保留原回报和画面；你也可以只手动点名另一位做互查。

渲染器每次只处理一单，有队列、画面大小、时长和内存限制。结束或取消后关闭浏览器和编码进程，清理本轮临时文件，。正式交付另存在记录数据库，渲染时会占用短时内存。
