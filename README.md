# Counterpoint

> Different voices. One piece of work.

“Give these cards a little more breathing room. Leave the buttons below alone.”

I'd say that to the agent I already know. It remembers which version I mean and why the last one felt cramped. In Counterpoint, it can turn that request into a brief: ask Codex to adjust the spacing, then have Antigravity check actual screenshots in both themes. When they're done, my familiar agent comes back and tells me what changed and what still needs a decision.

**Talk to the agent you know. Let it hand off the work and bring the result back in your language.** That's the idea behind Counterpoint.

[Watch an interactive handoff](https://elisekaiu.github.io/Counterpoint/demo/) · The hosted demo is in Chinese.

![A familiar agent sends a brief to two workers and brings the result back](docs/showcase/task-handoff.svg)

## How the work moves

- **Hand it to the right people.** Your agent writes a short brief with the goal, boundaries, and a check for “done.” Each worker takes it into its own session and workspace.
- **Review what actually rendered.** Attach reference images, PDFs, or DOCX files. Workers can return screenshots and short recordings, check their own work, or pass a preview to another worker for a second look.
- **One result, two audiences.** The first part is a plain-language update. The second is a technical handoff with evidence and next steps, ready to display collapsed.
- **Pause without starting over.** The workbench reports progress and supported tool activity. Park a task without losing its files or notes, pick up a different one, and resume the first later.
- **Come back when it matters.** Connect quota readings to warn or hold new work. Send completed reports to your own notification relay.

## Try it

With Node.js 22.13+ installed:

```sh
npm run demo
```

Two simulated workers complete a handoff, pause, resume, and report in your terminal. To connect a client, run `npm start` and try the [local API](docs/api.md).

## Bring your own agents

- [Coordinator integration](docs/coordinator.md): connect a familiar chat runtime or script to dispatch and read back its jobs.
- [Codex](docs/codex.md) and [Antigravity](docs/antigravity.md): sign in with each official CLI in a dedicated workspace. Antigravity uses [Google's supported ACP interface](https://antigravity.google/docs/cli/acp/).
- [Documents](docs/documents.md) and [screenshots and recordings](docs/media.md): install the add-ons you want to use.
- [Setup and quota controls](docs/setup.md) · [Report notifications](docs/notifications.md) · [FAQ](docs/faq.md) · [Source map](docs/source.md)

Photo-stack interaction inspired by [TheSAAADSalmon's chat-photo-stack](https://github.com/TheSAAADSalmon/chat-photo-stack).

[中文主分支](https://github.com/Elisekaiu/Counterpoint/tree/main)
