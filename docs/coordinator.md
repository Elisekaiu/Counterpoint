# Let your familiar agent hand off the work

The coordinator turns what you said into a small brief, picks the worker, and explains the result when it comes back. Any same-host chat runtime or script can play this role.

## Dispatch and read back

Set a separate random `FUDIAO_COORDINATOR_TOKEN` of at least 24 characters in your local `.env`. Give it to the trusted runtime on the same machine.

- **Dispatch:** `POST /api/coordinator/tasks` with the Bearer token and three fields: `id` (your request ID), `lanes`, and `text`. Lane keys are `work` for Codex and `agy` for Antigravity. Retrying the same ID and brief dispatches only once.
- **Read back:** `GET /api/coordinator/tasks/<taskId>`. The response includes each dispatched worker's status and report. This token is scoped to the coordinator's own assignments.

```sh
# Configure .env, then start the service in a separate terminal with npm start.
node --env-file-if-exists=.env examples/coordinator-bridge.mjs "Check the sample mobile layout. Focus on spacing; leave deployment alone."
```

Save the `taskId` to check later, or use the [completion event](notifications.md) to know when to fetch the report.

## One report for two readers

The visible update is for the person who asked. The folded handoff is for whoever continues. The stored message stays a single record.

```text
The mobile cards have room to breathe now. I checked both themes.

## Handoff
- Changed the card gap only.
- Checked at 390 px using synthetic screenshots.
- Desktop was left as is. See preview #42 before changing it.
```

The [parser](../src/terminal-report.mjs) accepts `## Handoff`, `## Handoff details`, and the Chinese handoff headings outside code fences. [Run the split example](../examples/split-report.mjs) to see the `summary` and `handoff` output. The coordinator endpoint returns both fields.
