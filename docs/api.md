# Local API

Run `npm run demo` for a complete simulated run, or start the persistent local service with `npm start`.

```sh
base=http://127.0.0.1:8787
api="$base/api/work/terminal"
curl "$base/"
curl "$api"
curl -X POST "$api" \
  -H "Origin: $base" -H 'Content-Type: application/json' \
  -d '{"id":"first-local-task","text":"@Codex @Antigravity Review the sample."}'
```

- `GET /api/work/terminal`: messages, worker state, and the current workbench. Use `?before=<id>` and `?after=<id>` to page in either direction.
- `POST /api/work/terminal/control`: send `{"action":"stop","lane":"work","jobId":123,"attempt":0}`. Use `"resume"` to continue. Take the job ID and attempt from the current workbench so a stale control can't affect a later task.
- `GET /api/work/terminal/images/<key>`, `/documents/<key>`, and `/videos/<key>`: read stored attachments. Video supports range requests.
- `GET /api/work/terminal/usage`: sample readings, or real readings if a local source is configured. POST the settings to the same endpoint: `mode` (`off`, `warn`, or `hold`) and `agy5h`, `agyWeekly`, `codexWeekly` thresholds from 1–90.

If a local access token is configured, use HTTP Basic Auth with username `fudiao`. Requests use the local Host, and writes include the local Origin. A trusted runtime can also use the separate [coordinator interface](coordinator.md).
