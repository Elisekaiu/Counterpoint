# How the work comes back

Imagine asking for more room around the mobile photo cards, while keeping the video and buttons where they are. The coordinator gives that brief to Codex, then asks Antigravity to look at the actual light and dark previews.

## See the work in progress

The workbench exposes tool activity, supported command output, and the current stage. The renderer can attach screenshots and a short interaction recording. The next worker can inspect the referenced image rather than relying on “looks fine here.”

The renderer handles one job at a time, closes its browser and encoder at the end, and cleans up temporary files. The finished report stays in the room.

## Two layers of reporting

![A short update for you and a separate technical handoff](showcase/report-and-handoff.svg)

“I fixed the mobile spacing and checked both themes. Should the desktop version change too?” is enough for the reader. The locations, checks, and loose ends can live in a separate handoff and stay folded until someone needs them.

## Put a task down and pick it up

![A workbench and the original task's stop and resume timeline](showcase/pause-and-resume.svg)

Stopping requests cancellation for one worker's current turn. Its draft, inputs, and on-disk changes are preserved, and other assignments can proceed. Resume restores the original task and lets the worker inspect existing changes before finishing.

The [quota guard](setup.md) can warn or hold new work. Use [report notifications](notifications.md) when you want to know about a finished delivery.

## Find one old message

Messages are paged by ID, so clients can build a draggable history preview, search their loaded records, and jump back to a particular handoff. See the [local API](api.md).
