# NeuralFeed for Mac (desktop app)

The Mac app is the home of NeuralFeed (D44). It lives in the menu bar, opens a full window, and
records which *kind* of app is in front, so time in an editor, a PDF reader or Slack counts
towards your day next to what the Chrome extension sees in the browser (D36). The code is in
`desktop/`: a Rust core with no UI (`desktop/core`) and a Tauri 2 app (`desktop/app`).

## What it records

Once a second it asks macOS which app is in front and how long since the last keyboard or mouse
input. It turns that into spans: the app, its category and a mode (for example Visual Studio
Code, `work` / `create`) with a start and an end. A new span starts when another app comes to
the front. Only these spans are stored.

| Kept | Never kept |
|---|---|
| The app in front (bundle id and the name macOS shows), its category and mode, with start and end times | Window titles, document or file names, URLs |
| Your settings: excluded apps, distraction apps, the extension id | Screen contents, screenshots, keystrokes or what you type |
| Daily rollups the extension sends (sums and lists, no raw events) | Page addresses, page titles, what you read or typed in Chrome |
| Chrome's time per registrable domain by mode, and its feed sessions (times and counts), per day | Creators' handles: the rollups keep them hashed |

- **Idle time does not count.** After 60 s with no input, nothing is recorded until you touch the
  keyboard or mouse again, and the span ends at your last input.
- **Watching is the exception.** A video player in front (VLC, IINA, TV and others in the Watch
  group) keeps counting without input for up to 3 hours, but only while macOS reports that
  something is keeping the display awake, as players do during playback. A paused video gets
  the normal 60 s.
- **Away from the screen does not count.** Sampling stops while the screen is locked, the Mac
  sleeps, or another user's session is in front (fast user switching), and the open span ends at
  its last sample. macOS is also asked not to App-Nap the recorder, and a tick that arrives late
  while you kept typing still counts the time in between.
- **Browsers are skipped.** Chrome, Safari, Firefox, Arc and other browsers are left to the
  extension, so browser time is never counted twice.
- **Excluded apps** (Settings) are never recorded.
- **Pause for 1 hour** stops recording; nothing is filled in afterwards.
- Spans are kept 30 days, then deleted, like the extension's raw events. So are Chrome's sites
  and feed sessions, by the day they belong to.
- **The app stays on this Mac.** The extension gets each span's category and mode only; the app's
  name and bundle id are for the window's **Sites and apps**, which draws each app with its own
  icon. Spans recorded before the app was kept show as "Apps in <category> (before app names)",
  with that category, in Sites and Week.

Everything stays in `~/Library/Application Support/com.neuralfeed.desktop/`
(`neuralfeed.sqlite3` and `settings.json`). Nothing is sent over the network.

### Which app counts as what

A bundled list maps about 200 apps by bundle id (`desktop/core/src/catalogue.json`): IDEs,
editors, terminals, office and design tools are Work / Create; Preview, Books, Kindle and PDF
readers are Long-form / Deep read; Slack, Mail, Messages, Zoom and Teams are Communication /
Communicate; video players are Video / Watch. Apps not on the list count as Other / Other.

To change or add apps, create `~/Library/Application Support/com.neuralfeed.desktop/apps.json`
in the same format; its entries win:

```json
{
  "groups": [
    { "class": "track", "category": "learning", "mode": "learn", "apps": { "com.example.Study": "Study" } },
    { "class": "ignore", "apps": { "com.example.Private": "Private" } }
  ]
}
```

Categories and modes are the shared core's (`packages/core/src/domain.ts`); a test fails if they
drift apart. Restart the app after editing the file. If the file has a mistake, the app uses the
bundled list and the panel says so ("apps.json has an error at line N; using defaults"). The
same goes for `settings.json`, whose broken copy is kept as `settings.json.invalid`.

## Always on (D43)

- The app starts at login by default, the first time a release build runs. You can turn this off
  in Settings, and it stays off.
- It records whether or not Chrome is open. Spans wait in the local queue until the extension
  acknowledges them, so time spent while Chrome was closed arrives when it opens again.
- Closing the window keeps it running in the menu bar. **Quit NeuralFeed** (Settings, or the menu
  bar icon's right-click menu) stops recording.

## Focus

A Focus session (Focus page) hides the apps on your distraction list while it runs, as if you
pressed Cmd-H. Apps are never quit, so no work is lost; clicking one in the Dock brings it back,
and it is hidden again within a second while the session lasts. Finder, the Dock, the login
window and NeuralFeed itself are never hidden. A notification says when the session ends.

## macOS permissions

- **Which app is in front:** none. It uses `NSWorkspace.frontmostApplication`, which needs no
  permission and gives the bundle id only.
- **Idle time:** none. `CGEventSourceSecondsSinceLastEventType` returns the time since the last
  input without reading any input, so neither Accessibility nor Input Monitoring is needed.
- **Hiding apps during Focus:** none (`NSRunningApplication.hide`).
- **Notifications:** macOS asks the first time the app sends one.
- **Login item:** macOS shows a "Background item added" notice when launch at login is set.

## Install

There is no signed download yet (signing needs the maintainer's Apple Developer account). Build
it from source:

```sh
cd desktop/app
pnpm install
pnpm tauri build          # writes NeuralFeed.app and a .dmg under desktop/target/release/bundle/
```

Move `NeuralFeed.app` to `/Applications`. Because it is unsigned, open it the first time with
right-click, **Open**. For development, `pnpm tauri dev` runs it with hot reload; development
builds do not register for launch at login.

## Connect to Chrome

1. Install the NeuralFeed extension. In its **Settings**, **Connect the Mac app**, allow it, then
   click **Copy** next to its **Extension ID** (32 letters a to p; `chrome://extensions` in
   Developer mode shows the same id).
2. In the app: **Settings**, **Chrome**, paste the id in **Extension ID**, **Connect**. First run's
   Chrome step has the same field. An id that is not 32 letters a to p is refused there.
3. This writes `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.neuralfeed.desktop.json`,
   which tells Chrome where the app is and which extensions may start it. The same file goes into
   Chrome Beta, Chrome Canary, Chromium, Brave and Edge when they are installed (their support
   folder exists). Each browser is tried on its own: Settings lists the browsers it went into and
   any that failed, with why, and the id is saved once at least one browser has it. Each id you connect is added to
   the file's `allowed_origins` and the ones already there stay, so a store build and an unpacked
   development build can both connect. A file that cannot be read or is not valid JSON is
   moved to `com.neuralfeed.desktop.json.bak` beside it and a fresh one is written; Settings says
   so. When the app is moved and updates the links at launch, such a file is left alone and only
   logged, so it never stops the app opening.
   Only entries of the form `chrome-extension://<32 letters a to p>/` are kept: any other entry
   (a typo, a wildcard) is dropped with a warning in the log, since Chrome rejects the whole file
   for one, and an `allowed_origins` that is not a list counts as empty. Next to the id connected
   now, **Remove** takes that id out of every browser's file and deletes a file left allowing no
   extension. To remove an older id, connect it again and click **Remove**.
4. Reload the extension. Settings, Chrome then says "Chrome connected" and when it last synced.

If you move the app, it points the login item and the browser links at its new place the next
time it starts. Run from the disk image, or straight from Downloads (macOS then runs a temporary
copy), it registers nothing and the panel asks you to move it to Applications first.

### The protocol

The extension calls `chrome.runtime.connectNative('com.neuralfeed.desktop')`. Chrome starts the
app's binary with the extension's origin as its argument, and the binary answers as the native
host instead of opening a window. Messages are Chrome's framing (a 32-bit length, then JSON).
Version 1, documented in full in `desktop/core/src/native.rs`:

| Extension sends | App answers |
|---|---|
| `hello {v, extensionVersion, browserId}` | `hello {appVersion, minVersion, maxVersion, wipeRequested, features}`: `browserId` is a random id the extension keeps per browser profile, and `wipeRequested` is true until that browser has deleted its copy after a delete in the app (a browser first seen after it has nothing to delete); `features` lists the optional parts the app takes: `activity` requests, and `reports` (the `weeklyReadout` and `wrapUpAt` settings in a config); an older app leaves it out and is never sent them |
| `pull {max?}` | `events {events}`: unacknowledged `DesktopAppEvent`s, oldest first, at most 500 |
| `ack {ids}` | `acked {count}` |
| `rollups {rollups: [{day, scope, closed, data}]}` | `stored {stored, frozen}` (the current day is replaced; closed days are frozen) |
| `summary {day, data}` | `stored` |
| `activity {days: [{day, sites, sessions}]}` | `stored {stored, frozen: 0}`: per day, `sites` is `[{domain, category, msByMode}]` (registrable domains only) and `sessions` the feed sessions `[{id, platform, startedAt, endedAt, attendedMs, posts, chosenShare, intention?}]`. A day is checked whole (unknown fields, a domain with a path or capitals, bad times are refused as `invalid`) and replaced whole, closed or not |
| `config {sinceRevision?, storeId?}` | `config {revision, storeId, settings, siteRules, featureBlocks}` or `unchanged {revision, storeId}` |
| `putConfig {revision, settings, siteRules, featureBlocks}` | `config {...}`: the config that won |
| `notify {id, title, body, route}` | `notified {shown}`: while the app runs, queued for it to post within a second; otherwise `shown: false` with nothing stored, and the extension shows the nudge in Chrome, so it never shows twice |
| `wipe` | `wiped`: the rollups, summaries and browser config are deleted, and the store takes a new id, so revisions restart at 0; the app's own events stay and are sent again, unacknowledged, since the rollups that held them are gone (the app's window and menu bar total need them, and the extension's dialog says so). Sent when the user deletes everything, or on the next connection if the app was away. When `hello` answers `wipeRequested` (the user deleted everything in the app), the extension first deletes its records, keeping its settings, rules and switches, then sends `wipe` |

Every response carries `"v": 1`, and `hello` is answered whatever version it carries. A
response over 1 MB (a large config) arrives as `chunk {index, count, data}` messages; join
`data` in order and parse it. An inbound message over 1 MB is skipped with a `too_large` error. After the extension has asked for config once, a newer
revision is pushed as an extra `config` message. Errors are `error {code, message}` and the
connection stays open. Events come again until acknowledged, so ingest is idempotent by id. A
shared example is in `desktop/fixtures/desktop-app-events.json`.

### The extension's side

The bridge lives in `extension/src/bridge/`. It runs only once the optional `nativeMessaging`
permission is granted, and stops when it is revoked.

- **Sessions, not a standing port.** Each sync is a session: connect, `hello`, sync,
  disconnect, so neither the service worker nor the host process stays up between them
  (measurements in [performance.md](performance.md)). A session runs on an alarm every 2
  minutes, on browser startup, when the permission is added, and 2 s after the last config edit
  or rebuilt rollup (several edits within 2 s go out as one revision). A page that opens a
  runtime port named `neuralfeed-dashboard` (`DASHBOARD_PORT`) keeps the connection open, syncing
  every 30 s, until it closes. If the app speaks no version this extension speaks, it
  disconnects and waits for an update. `local:desktopConnected` is `true` while the app answers
  (set by each session's `hello`, cleared when one fails), and `local:desktopLastSyncAt` holds the
  end of the last full sync. A failed session is retried on an alarm after 30 s, doubling to 30
  minutes, and the backoff resets only after a full sync; changes made meanwhile wait for the
  retry. The same failure (such as the app not being installed) is logged once per browser
  session.
- **Sync.** One request is in flight at a time. It pulls
  events until none are left, stores them as `desktop` visits under their own ids in one
  transaction, and acknowledges them after the commit. Invalid or out-of-range events are
  acknowledged and dropped. It then sends the rollups of every day rebuilt since the last sync,
  packed under 1 MB a message, with a `summary` (the headline numbers) per day. The current day
  is sent open whenever it changes, and once more closed at 06:00 (2 h after its 04:00 end, so late
  batches and app spans across 04:00 still reach it; the app takes updates until then). The first sync sends every
  stored day.
- **Sites and sessions.** When the app's `hello` lists `activity`, the same days also go as
  `activity`: the browser visits' attended time per registrable domain by mode, and the day's
  feed sessions with their posts and chosen-for-you share. Excluded domains and excluded
  sensitive categories are left out, as they are when recording, and so are the sessions of a
  platform whose domain is excluded. A change to the exclusions sends every stored day again,
  so the app drops what is newly excluded. Desktop visits (the app's own spans) are left out, so app time is counted once. Only days the extension still has raw
  records for (30 days) are sent, since an older day would arrive empty. The first sync with an
  app that newly takes `activity` sends every such day (`local:desktopActivityBackfilled`).
- **Config.** The config holds the site rules, every hide switch and feature block by id, and
  the shared settings `bedtimeMinute`, `excludedDomains`, `excludedSensitive`, `pausedUntil` and
  `focusList`. The tracking scope and platforms stay per browser, since they follow its
  permissions. On connect the extension asks with `sinceRevision`. An edit on either side wins
  by revision: the app keeps the revision, an extension edit goes out as the agreed revision
  plus one, and the app stores it only if that is higher than its own, so an app edit made
  meanwhile wins the tie. A tie keeps both edits: the extension applies the app's copy, puts its
  own edits to other rules (by id), switches and settings on top and sends that as the next
  revision. Where both sides changed the same rule, switch or setting, the app's copy stays and
  `local:desktopConfigConflict` (`{at, subjects}`) is set for a "Changed on your Mac" notice; the
  same happens when the app is two or more revisions ahead. A config from the app is applied
  through the focus store, one write per store, so effect reporting sees its changes. An empty app takes the extension's config as revision 1. Each app
  database has a random store id, sent with every config: when it differs from the one the
  extension last synced with (the app was reset or reinstalled), the app wins and the extension
  adopts its config, whatever the revisions.
- **Notifications.** Nudges go to the Mac app while `local:desktopConnected` is true: `notify`
  runs in a session of its own, or on the dashboard's open connection, and the nudge shows in
  Chrome instead when the app is not running or can't be reached.
- **In the app.** The `history` command returns the stored rollups, the app's spans (with
  their app) and Chrome's `activity` for a range of days. The extension's rollups already trim
  desktop time the browser covered, so the sum of a day's scopes is the whole day. **Sites and
  apps** lists the apps by name, with their icons, next to Chrome's domains, and drops a domain
  or sensitive category excluded since it was sent. **Feeds** shows Chrome's sessions, and its
  creators from the rollups by hashed id: handles never leave the browser.
- **Status.** The window's sidebar and the menu bar panel say "Chrome connected" with when it last
  synced (the extension's last `hello`, every 2 minutes while Chrome runs), or "Chrome not
  connected" after 10 minutes without one, with **Set up** or **Fix**, which opens Settings on
  the Chrome pane. `browser_config` and `set_browser_config` read and edit the config;
  the extension gets an app edit in the next session, within 2 minutes (30 s while the dashboard
  is open).
- **Tests.** `extension/src/bridge/*.test.ts` run against a fake host that speaks the protocol.
  `contract.test.ts` runs the same bridge against the real host binary; CI builds it on macOS and
  sets `NEURALFEED_NATIVE_HOST`, and the file is skipped without it.

## Uninstall

1. Quit NeuralFeed (menu bar icon, right-click, **Quit NeuralFeed**).
2. Delete `/Applications/NeuralFeed.app`.
3. Delete its data: `rm -r ~/Library/Application\ Support/com.neuralfeed.desktop`.
4. Remove the browser links:
   `rm ~/Library/Application\ Support/*/NativeMessagingHosts/com.neuralfeed.desktop.json ~/Library/Application\ Support/*/*/NativeMessagingHosts/com.neuralfeed.desktop.json`.
5. If it still shows in **System Settings, General, Login Items**, remove it there.

## Limits

- Two browsers connected on the same day send the same scopes, and the later copy replaces the
  earlier one in the app.
- macOS only for now. Windows and Linux builds compile but record nothing yet.
- It knows the kind of app, not what you do in it: an hour in Preview counts as deep reading
  whether or not you read.
