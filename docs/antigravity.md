# Bring Antigravity into Counterpoint

Counterpoint launches the official Antigravity CLI using [Google's supported Agent Client Protocol (ACP) interface](https://antigravity.google/docs/cli/acp/). The CLI handles sign-in; Counterpoint sends work and listens for progress and reports.

## Start with one small task

Install the CLI from [Google's setup guide](https://antigravity.google/docs/getting-started/?tab=cli). On macOS or Linux, run the following from the repository root as the account that will run Counterpoint:

```sh
agy --version
agy acp --help
mkdir -p "$PWD/data/agy-home"
chmod 700 "$PWD/data/agy-home"
HOME="$PWD/data/agy-home" agy acp --login
npm run start:agy
```

The dedicated login home is `data/agy-home`; the work directory is `data/agy-workspace`. To use a different login home, match `HOME` at login to `TERMINAL_AGY_HOME` at startup. If the binary is outside PATH, set `TERMINAL_AGY_BIN`.

Check for `agy: "native"` in `GET /demo-info`. Send a small first task through the [local API](api.md):

```text
@Antigravity Tell me in one sentence what task you received.
```

Native turns use your account's quota. Use `npm run start:agents` when both providers are ready, or `npm start` to return to simulation.

## Give this workspace its own instructions

```sh
cp examples/agy-profile.example.json data/agy-profile.json
TERMINAL_AGY_PROFILE="$PWD/data/agy-profile.json" npm run start:agy
```

In `instructions`, describe the project's boundaries and how to verify changes. Leave `model` empty and `effort` as `auto` for CLI defaults. Use the options your account exposes if you want to pick them. Restart after changing instructions or tools to create a new work session scope.

## Try one read-only MCP tool

Add this entry to `mcpServers` in your local profile:

```json
{
  "name": "read_only_example",
  "command": "/absolute/path/to/node",
  "args": ["/absolute/path/to/Counterpoint/examples/read-only-mcp.mjs"]
}
```

Run `command -v node` for the binary path. Restart and ask Antigravity to call `demo_status`, which returns a fixed message. The reference integration declines operations that require an interactive approval. Remove an item from the list and restart to turn it off. See Google's [MCP](https://antigravity.google/docs/mcp/?hl=en), [Skills](https://antigravity.google/docs/skills/), and [permissions](https://antigravity.google/docs/permissions/) documentation for the official CLI's tools and controls.
