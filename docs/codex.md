# Bring Codex into Counterpoint

Install the [official Codex CLI](https://developers.openai.com/codex/cli/). Counterpoint connects to its [App Server](https://developers.openai.com/codex/app-server/) on macOS or Linux.

```sh
codex --version
codex app-server --help
mkdir -p "$PWD/data/codex-home"
chmod 700 "$PWD/data/codex-home"
HOME="$PWD/data/codex-home" CODEX_HOME="$PWD/data/codex-home" \
  codex login -c 'cli_auth_credentials_store="file"'
npm run start:codex
```

Check for `codex: "native"` in `GET /demo-info`, then send a small `@Codex` task. Use the [official sign-in guide](https://developers.openai.com/codex/auth/) for your account type. Set `TERMINAL_CODEX_BIN` if you need to name the binary explicitly.

For custom work instructions, create a local `data/codex-profile.json`:

```json
{
  "model": "",
  "effort": "auto",
  "instructions": "Only take tasks from the workroom. Make small changes, verify them, and ask before deploying."
}
```

```sh
TERMINAL_CODEX_PROFILE="$PWD/data/codex-profile.json" npm run start:codex
```

The default work directory is `data/codex-workspace`. Codex uses the official workspace-write sandbox with command networking off. Counterpoint tracks the native turn for cancellation and saves the work thread for resuming. Check the changed files before continuing an interrupted command.
