# Get a report notification

After Codex or Antigravity commits a final report, Counterpoint can send a completion event to a local listener:

```dotenv
FUDIAO_REPORT_WEBHOOK_URL=http://127.0.0.1:8789/fudiao-reports
FUDIAO_REPORT_WEBHOOK_TOKEN=
```

Use a literal loopback address (`127.0.0.1` or `[::1]`) in the service's network namespace. If you set a token, check the corresponding Bearer value in your listener.

The event contains `type: fudiao.report.completed`, a stable `eventId`, `agent`, `reportId`, and short `title` and `body` strings suitable for a lock screen. Counterpoint attempts one POST with a 2.5-second deadline. A failed notification doesn't change the report. Your listener can enqueue it and use `eventId` to deduplicate device delivery.

For phone notifications, connect the listener to your Web Push sender and set up subscriptions, the service worker, and the click route in your PWA.
