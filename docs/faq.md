# FAQ

### Can my usual chat agent be the coordinator?

Yes. Any trusted same-host chat runtime or script can [send a brief and read back results](coordinator.md). WeChat is one possible entry point.

### Can I use Claude Code instead?

Suggested reading: [-P pipeline · 从零搭一条聊天管线](https://saekisui.github.io/claude-p-pipeline/?v). See [Claude Code's official guide](https://code.claude.com/docs/en/headless) for flags.

```sh
claude -p 'Review the synthetic sample and report back.' --output-format json
```

You can write an adapter around that CLI using `startDemo({run})` in `src/server.mjs`. Hand it the brief, return its result, and wire up streaming, cancellation, and session persistence as needed for the chosen client.

### What do I need on a VPS?

A reference setup uses Linux x86-64, Node.js 22, Docker Compose, and about 8 GB RAM. The command-line demo just needs Node.js. Native modes use the providers' official CLIs. Document extraction uses Python 3 and Poppler; the [optional renderer](media.md) handles screenshots and recordings.

### What can the workers read?

Counterpoint can extract text from PDFs and DOCX files, or render up to four pages of an image-only PDF for workers that support images. [See the document notes](documents.md).

### How do I connect quota readings and notifications?

Your usage collector writes the local [quota reading format](../examples/quota.example.json). See [quota setup](setup.md) for warn/hold behavior. A committed report can trigger a local [completion webhook](notifications.md); connect that to your own Web Push sender and PWA subscription flow.
