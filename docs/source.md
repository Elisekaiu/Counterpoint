# Source map

- **Dispatch and reports:** [coordinator.mjs](../src/coordinator.mjs), with a runnable [coordinator example](../examples/coordinator-bridge.mjs).
- **Two-part reports:** [terminal-report.mjs](../src/terminal-report.mjs) and the [split-report example](../examples/split-report.mjs).
- **PDF and DOCX:** [local-document-decoder.mjs](../src/local-document-decoder.mjs) and [generated-fixture tests](../test/local-documents.test.mjs).
- **Work state and resume:** [terminal-room.mjs](../src/terminal-room.mjs), with [Codex](../src/codex-reference.mjs) and [Antigravity](../src/agy-reference.mjs) adapters.
- **Screenshots and short recordings:** [renderer/](../renderer/) and [fudiao-capture-runner.mjs](../src/fudiao-capture-runner.mjs), which collects files, optionally runs visual review, and cleans up.
- **Quota and completion events:** [quota-guard.mjs](../src/quota-guard.mjs) and [report-notifier.mjs](../src/report-notifier.mjs).
- **Try it:** `npm run demo` and `npm test`. Parser-specific tests run when the corresponding tools are installed.
