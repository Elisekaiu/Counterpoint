# Set up your workspace

Start with `npm run demo`. When you're ready to connect your own tools, copy `.env.example` to `.env` and fill in what you need.

- **Local API:** `TERMINAL_PORT` controls the port. Optionally set a random `FUDIAO_ACCESS_TOKEN` of at least 24 characters for HTTP Basic Auth with username `fudiao`.
- **Agents and work instructions:** follow the [Codex](codex.md) and [Antigravity](antigravity.md) guides. Keep the login homes and work profiles in your own environment.
- **Coordinator:** create a separate `FUDIAO_COORDINATOR_TOKEN` for the [handoff interface](coordinator.md).
- **Media and notifications:** configure the [renderer](media.md) and [report event receiver](notifications.md).

## Quota guard

Point `FUDIAO_QUOTA_FILE` at a local JSON file maintained by your own usage reader. Follow the [example](../examples/quota.example.json): `remaining` is a percentage, `at` is the measurement time, and `resetAt` is optional. Write to a temporary file and replace the existing file atomically.

Choose whether to warn or hold new jobs when quota is low. Running jobs finish; held jobs wait for fresh readings above the configured threshold. With no usage file configured, the API returns example readings.
