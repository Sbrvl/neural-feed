# Performance

Measurements against the spec's performance budgets (section 18), newest first.

## Desktop bridge: sessions instead of a standing port (December 2026)

The bridge used to hold a native messaging port open for as long as the browser ran, syncing
every 30 s. Chrome keeps an extension service worker alive while it has a native port open, so
the worker never stopped, and the host process lived as long as the browser. Now each sync is a
session (connect, `hello`, sync, disconnect) on a 2 minute alarm, after changes and while the
dashboard is open; see [desktop.md](desktop.md).

| | Before (standing port) | After (sessions) |
| --- | --- | --- |
| Host process alive | 100% of browser uptime | 20 to 50 ms per session, 0.02 to 0.04% of the time with one session per 2 min |
| Service worker alive, idle browser | 100% (the port keeps it alive) | the session plus Chrome's 30 s idle timeout, at most about 25% of the time |
| Delay of an app edit reaching the extension | up to 30 s | up to 2 min, 30 s with the dashboard open |
| Delay of a local edit reaching the app | 2 s | 2 s |

How it was measured:

- **Host process lifetime**: `extension/src/bridge/contract.test.ts` spawns the real host for
  each session and times spawn to exit; it fails if a session's host lives 5 s or more. Over six
  runs on an M-series Mac (three debug, three release builds) each run's five sessions took
  18 to 54 ms, and 64 to 100 ms for the one that receives a 1.2 MB config in chunks. Before,
  the host only exited when the port closed, so its lifetime was the browser's.
- **Service worker lifetime**: Chrome stops an extension worker after 30 s without events, and an
  open native port counts as activity. Before, the port was always open; after, the worker
  stops about 30 s after each session ends unless other events (tracking, alarms) wake it. This
  is from Chrome's documented lifecycle and the code, not timed in a browser; check it with
  `chrome://serviceworker-internals` (manual-testing.md, desktop bridge step 9).
