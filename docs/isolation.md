# A place for conversation and a place for work

Your regular conversation stays where it is. When it's time to work, the familiar agent writes a brief with just what the job needs.

```mermaid
flowchart LR
  C["You and your familiar agent"] -->|Goal, boundaries, acceptance| T["Counterpoint workroom"]
  T --> W["Codex work session"]
  T --> G["Antigravity work session"]
  W -->|Report and handoff| T
  G -->|Report and handoff| T
  T -->|Result of this task| C
```

- **Records:** the workroom stores tasks, states, attachments, and results separately. A coordinator token reads the results of its own assignments.
- **Sessions:** Codex resumes a work thread; Antigravity keeps a dedicated ACP work session. Both receive the current task and relevant workroom context.
- **Instructions:** keep the conversational style in your regular chat. Keep project conventions, allowed directories, and verification instructions in your work profile.
- **Collaboration:** mentions route work. Reports and referenced previews are shared collaboration materials inside the workroom.

For stronger isolation in your own deployment, give each worker only the accounts, directories, and external tools it needs. The package defaults to a single-user local setup.
