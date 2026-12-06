# Send back the screen you actually saw

An active worker gets a temporary delivery directory. It can place PNG, JPEG, WebP, or MP4 outputs there before submitting a report. Up to four images fit in a report, at most 4 MiB each and 10 MiB in total. A report can include one MP4 up to 16 MiB.

To ask another worker to review an image, address them and cite the preview number, for example: “@Antigravity, review preview #42 for spacing on a narrow screen.” A video is useful to play back the interaction; attach a still if you need a model to judge a specific frame.

## Enable the screenshot and recording service

Run the renderer on a Linux host with Docker Compose. The Node service and renderer communicate over a private Unix socket:

```sh
umask 077
export FUDIAO_RENDER_SOCKET_DIR="$(mktemp -d /tmp/fudiao-render.XXXXXX)"
export FUDIAO_RENDER_UID="$(id -u)"
export FUDIAO_RENDER_GID="$(id -g)"
docker compose -f renderer/compose.yaml up --build -d
docker compose -f renderer/compose.yaml ps
```

When the renderer is healthy, start the native-agent mode from the same shell. The build installs Chromium, FFmpeg, and fonts; the running renderer is network-isolated.

In the delivery directory, a worker can place a `capture.json` pointing at local work:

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
  "width":390,
  "height":844,
  "scale":1
}
```

Keep the capture root and assets in that worker's workspace. Capture jobs run one at a time. The browser, encoder, and temporary files are released after a job completes, fails, or is canceled; committed reports live on disk.

Set `FUDIAO_SELF_REVIEW=1` to send actual returned screenshots back to the same worker for one short visual review before it delivers. This may use account quota. The regular report and its images are retained if that extra pass fails.
