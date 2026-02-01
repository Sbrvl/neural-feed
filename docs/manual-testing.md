# Manual testing

Checks that need a person, a real browser and logged-in accounts. Run them before a release and
whenever a platform changes its layout.

## Feed adapters on live sites

The adapters in `extension/src/adapters/<platform>/` are tested against synthetic fixtures. The
smoke snippet runs the same code on the page you have open, so you can check that the live
layout still matches. It only reads the page and prints counts, keys, sources and formats, author handles as hashes
and post text as a length. It never prints post text, handles or the URL, and never changes the
page.

1. Build the snippet:

   ```sh
   cd extension
   node scripts/adapter-smoke.mjs
   ```

   It writes `extension/.output/adapter-smoke.js`.

2. In your everyday Chrome, logged in, open one of the pages below and scroll a little so the
   feed has loaded a few items.
3. Open DevTools (Cmd+Option+J), paste the contents of `adapter-smoke.js` into the console and
   press Enter. Chrome may ask you to type `allow pasting` first.
4. Read the four tables: totals, items by source, items by format, and up to eight samples.

What to look for everywhere:

- `feedPage` is `true` on the pages listed here and `false` elsewhere.
- `items` roughly matches the number of posts rendered. `unidentified` should be small: a few
  placeholders still loading is normal; most items unidentified means a selector broke.
- `withAuthor` and `withText` are close to the identified count.
- Scroll, open "see more" on a post, run the snippet again: that sample shows `expanded: true`.
- The same post keeps the same key when you run the snippet twice.

Labels (Sponsored, Suggested, Follow, LinkedIn's "… likes this" headers) are read from per-language
tables for en, fr, de, es, pt, it and nl in `extension/src/adapters/labels.ts`. On a page in another
language, items whose source depends on a label show `unknown`. If you use one of the covered
languages other than English, check that sponsored and suggested items are still recognised.

Record what you saw in the platform's row of the PR or issue that asked for the check.

### YouTube

| Open | Expect |
|---|---|
| `youtube.com/` (home) | `surfaceSource: suggested`; videos `long_video`, Shorts shelf `short_video`, live streams `live`; ads `sponsored`; `mediaMs` set for most videos. |
| `youtube.com/feed/subscriptions` | Every item `followed`. |
| `youtube.com/results?search_query=…` | Results `searched`, ads `sponsored`. |
| `youtube.com/shorts/…` | The Short on screen is identified, `short_video`, `suggested`, with `mediaMs` once it plays. Shorts further down may be `unidentified` until they load. |
| `m.youtube.com/` (mobile layout, from references) | Videos identified with author and length, ads `sponsored`. |
| `youtube.com/watch?v=…` | One item, the video, `long_video` (or `live`), `unknown` source, author set. Opening the description sets `expanded`. |

### TikTok

| Open | Expect |
|---|---|
| `tiktok.com/foryou` | Cards `short_video` (photo posts `carousel`), `suggested`; the card on screen has author and text. Ads `sponsored`. |
| `tiktok.com/following` | Cards `followed`; suggested accounts mixed in (with a Follow button) `suggested`. |
| `tiktok.com/explore` | Grid tiles identified, `suggested`. |
| A video page `tiktok.com/@user/video/…` | One item, `unknown` source. Check the player selector (`[data-e2e="detail-video"]`) still matches: from references, not verified live. |

### Instagram

| Open | Expect |
|---|---|
| `instagram.com/` (home) | Posts from accounts you follow `followed`; "Suggested for you" posts `suggested`; Sponsored posts `sponsored`; carousels `carousel`. |
| `instagram.com/reels/` | The reel playing is identified from the URL, `short_video`, `suggested`. Others may be `unidentified` until they play: check how many. |
| `instagram.com/explore/` | Grid tiles identified, `suggested`. |
| A post `instagram.com/p/…` | The post identified, `unknown` source, caption text length above 0. |

### LinkedIn

| Open | Expect |
|---|---|
| `linkedin.com/feed/` or `/feed/foryou/` | `surfaceSource: suggested`. Posts from connections `followed`; posts with a "Follow …" button or a Suggested label `suggested`; Promoted posts `sponsored`; PDF carousels `document`. The composer and "New posts" are not items. |
| `linkedin.com/feed/following/` (if your account has it) | Everything `followed` except Promoted posts. |

LinkedIn is read-only (D25): the snippet only reads the page.

### X

| Open | Expect |
|---|---|
| `x.com/home`, For you tab | `surfaceSource: suggested`, posts `suggested`, ads `sponsored`. |
| `x.com/home`, Following tab | `surfaceSource: followed`, posts `followed`. |
| `x.com/search?q=…` | Posts `searched`. |
| A post `x.com/user/status/…` | Post and replies, `unknown` source. |

Built from public references, not yet verified live: the ad marker
(`placementTracking` wrapper or an `Ad` label), the tab position rule and the expand toggle.

### Reddit

| Open | Expect |
|---|---|
| `reddit.com/` (home) | Posts from joined communities `followed`; recommended posts (`recommendation-source`) `suggested`; `shreddit-ad-post` `sponsored`; galleries `carousel`. |
| `reddit.com/r/popular/` | Everything `suggested` except ads. |
| A community you joined, `reddit.com/r/…/` | `followed`. One you haven't joined: `unknown`. |
| `reddit.com/search/?q=…` | Results `searched`. |
| `old.reddit.com/` | Posts identified from `data-fullname`, `followed`; promoted posts `sponsored`. |

Built from public references, not yet verified live: the `recommendation-source` and
`subscribed` attributes, the search result unit and the video player's shadow root.

## Desktop app (macOS)

Build it first: `cd desktop/app && pnpm install && pnpm tauri build`, then move
`desktop/target/release/bundle/macos/NeuralFeed.app` to `/Applications`.

1. **First launch.** Right-click the app, **Open**, confirm the unsigned-app dialog.
   - A three-line icon appears in the menu bar; there is no Dock icon.
   - macOS shows a "Background item added" notice: launch at login was switched on.
   - Expected: no Accessibility, Input Monitoring or Screen Recording prompt.
2. **Recording.** Use an editor (for example VS Code or TextEdit) for two minutes, then click the
   menu bar icon. The panel shows time under Create and "Now: Create". Open Preview for a minute:
   Deep read appears.
3. **Idle.** Leave the Mac untouched for two minutes, then open the panel: "Not counting right
   now", and the minutes did not grow while you were away.
4. **Browsers are skipped.** Use Chrome for a minute: app time does not grow.
5. **Pause.** Click **Pause for 1 hour**: the panel shows "Paused until ..."; **Resume now**
   brings it back.
6. **Window.** Right-click the menu bar icon, **Open NeuralFeed**: the window opens with a Dock
   icon and the sidebar (Today, Week, Feeds, Focus, Settings). Closing it keeps the menu bar icon
   and removes the Dock icon. Opening the app again from Finder or Spotlight opens the window.
7. **Focus.** On Focus, add an app you have open (for example Messages) to Distracting apps and
   start a 25-minute session. The app hides within a second and hides again if you bring it back.
   **End session**: it stays where it is. The first time, macOS asks to allow notifications;
   allow them, start a 1-minute session (temporarily) or wait, and check "Focus session done".
8. **Excluded apps.** In Settings, exclude your editor; its time stops growing.
9. **Connect to Chrome.** In the extension's Settings, **Connect the Mac app**, click **Copy**
   next to the Extension ID. In the app's Settings, **Chrome**, type `abc` in **Extension ID**
   and **Connect**: it says an id is 32 letters from a to p and writes nothing. Paste the copied
   id, **Connect**. Check that
   `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.neuralfeed.desktop.json`
   exists with the app's path and `chrome-extension://<id>/`, and that Settings says
   "Connected in Chrome" plus any of Chrome Beta, Canary, Chromium, Brave or Edge you have, each
   with the same file in its own `NativeMessagingHosts` folder. Connect a second id (an unpacked
   copy of the extension): the file lists both origins. Reload the extension: Settings, Chrome says
   "Chrome connected" with the last sync. Then go through **Connect the
   extension** below.
10. **Move to Applications.** Open the app straight from the mounted disk image: the panel shows
    "Move NeuralFeed to Applications", and Connect and Start at login refuse. Quit, drag it to
    Applications, open it: the card is gone and Login Items lists NeuralFeed from
    /Applications.
11. **Sync after Chrome was closed.** Quit Chrome, use an editor for five minutes, open Chrome.
    The extension receives those minutes on its next pull.
12. **Launch at login.** Log out and in: the menu bar icon is back. Turn **Start at login** off in
    Settings, log out and in: it does not start.
13. **Quit and uninstall** as in `docs/desktop.md`.

### Connect the extension

Until the dashboard's Settings page has a button for it, grant the optional permission by hand:
open `chrome-extension://<id>/blocked.html`, open DevTools on it, and run
`await chrome.permissions.request({ permissions: ['nativeMessaging'] })` in the console, then
**Allow**. Below, "the worker console" is the service worker's DevTools from `chrome://extensions`,
and `sqlite3 "$DB"` means
`sqlite3 ~/Library/Application\ Support/com.neuralfeed.desktop/neuralfeed.sqlite3`.

1. **Connected.** In the worker console, `await chrome.storage.local.get(['desktopConnected',
   'desktopLastSyncAt'])` gives `true` and a time within the last 2 minutes.
2. **Events arrive once.** Use an editor for two minutes, wait 2 minutes. In DevTools, Application,
   IndexedDB, `neuralfeed`, `visits` holds `desktop-...` visits with no domain, and
   `sqlite3 "$DB" "select count(*) from events where acked_at is null"` gives 0 (or only the span
   still open in the app).
3. **Rollups reach the app.** Within 2 minutes, `sqlite3 "$DB" "select day, scope, closed from
   rollups"` lists today with `closed` 0 for `desktop` and the browser scopes you used, and
   `select day from summaries` lists today. After 06:00 the previous day shows `closed` 1.
4. **Config from the extension.** In the worker console, run
   `await chrome.storage.local.set({ focusRules: [{ id: 't1', domain: 'example.com', kind: 'block',
   enabled: true, createdAt: Date.now() }] })`. Within a few seconds
   `sqlite3 "$DB" "select revision, config from browser_config"` shows the rule at a higher
   revision.
5. **Config from the app.** Edit the config in the app's store, for example
   `sqlite3 "$DB" "update browser_config set revision = revision + 1, config = json_set(config,
   '$.siteRules', json('[]'))"`. Within 2 minutes, `example.com` opens again and
   `await chrome.storage.local.get('focusRules')` is empty.
6. **Host missing for a while.** Move the host binary away: within 2 minutes
   `desktopConnected` turns `false` and the worker console shows one warning. Put it back: the
   next retry (30 s, then doubling up to 30 minutes) reconnects; reloading the extension
   reconnects at once.
7. **App not installed.** Move the `com.neuralfeed.desktop.json` manifest out of
   `NativeMessagingHosts` and reload the extension: one "native messaging host not found"
   warning in the worker console, not one per retry, and no errors. Put it back.
8. **Permission revoked.** `await chrome.permissions.remove({ permissions: ['nativeMessaging'] })`
   from the `blocked.html` console: `desktopConnected` turns `false` and nothing retries.
9. **Sites and sessions reach the app.** Browse two or three sites for a few minutes and scroll a
   feed. Within 2 minutes `sqlite3 "$DB" "select day, json_array_length(data, '$.sites'),
   json_array_length(data, '$.sessions') from activity"` lists today with those counts, and
   `select data from activity` holds domains only: no paths, titles or handles. In the window,
   **Sites and apps** lists those domains next to the apps you used, each app with its own icon
   (old spans from before this version show under their category), and **Feeds** lists the
   session. Exclude one of the domains in the extension: within 2 minutes it is gone from
   **Sites and apps**.
10. **Chrome status.** The window's sidebar and the menu bar panel say "Chrome connected" and
    "Synced N min ago". Quit Chrome and wait 10 minutes: they say "Chrome not connected" with
    **Fix**, which opens Settings on the Chrome pane.
11. **Sessions.** In Activity Monitor, `neuralfeed-native-host` appears only for a moment every 2
   minutes. In `chrome://serviceworker-internals`, with no tabs open the extension's worker goes
   from RUNNING to STOPPED about 30 s after each session. Opening a page that connects a
   `neuralfeed-dashboard` port keeps the host running until the page closes.

Talking to the native host without the extension (prints the hello reply):

```sh
python3 - <<'EOF'
import json, struct, subprocess
p = subprocess.Popen(["/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop",
                      "chrome-extension://test/"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
msg = json.dumps({"v": 1, "type": "hello"}).encode()
p.stdin.write(struct.pack("=I", len(msg)) + msg); p.stdin.flush()
n = struct.unpack("=I", p.stdout.read(4))[0]; print(json.loads(p.stdout.read(n)))
EOF
```

Signing and notarisation need the maintainer's Apple Developer account and are not tested yet.

## Focus tools

Needs a Chrome build loaded from `extension/.output/chrome-mv3` (`pnpm build`) and host access to
the sites under test (platform opt-in, or "Whole browser"). Rules are set from the service
worker console (`chrome://extensions` → NeuralFeed → service worker) until the settings UI lands,
for example:

```js
await chrome.storage.local.set({
  focusRules: [
    {
      id: "r1",
      domain: "reddit.com",
      kind: "block",
      enabled: true,
      createdAt: Date.now(),
    },
  ],
});
await chrome.storage.local.set({
  focusSwitches: ["hide.youtube", "feature.instagram.reels"],
});
await chrome.declarativeNetRequest.getDynamicRules(); // what is applied
```

1. **Block:** with the rule above, open `https://www.reddit.com/r/anything` and
   `https://old.reddit.com`. Both land on the block page reading "You blocked reddit.com.", and its
   address holds only `?d=reddit.com&r=block&n=…` (no path; `n` is the session nonce).
2. **Pause and override:** "Open for 5 minutes" stays disabled for 5 s with a countdown (and a bar,
   unless the OS has Reduce motion on, where the bar is absent). Pressing it opens
   `https://reddit.com/`; browsing works for 5 minutes, then a new navigation is blocked again.
   Reload the block page: it reads "Opened 1 time today."
3. **Close tab** closes the tab.
4. **Schedule:** a rule `{ kind: 'schedule', schedule: { days: [0,1,2,3,4,5,6], start: '<now-1 min>', end: '<now+2 min>' } }`
   blocks with "… is blocked until HH:MM" and unblocks within about 30 s of the end time without
   any action. Repeat with a window crossing midnight if the clock allows.
5. **Limit:** `{ kind: 'limit', dailyMinutes: 1 }` on a site with tracking on; after about a minute of
   attended time the next navigation shows "You set a 1-minute daily limit for …". A tab already open on that site
   is sent to the block page at the same check.
6. **Focus session:** set `focusList: ['reddit.com']`, then set
   `focusSession: { startedAt: Date.now(), endsAt: Date.now() + 120000, domains: ['reddit.com'] }`
   and check that reddit is blocked "until HH:MM, when your focus session ends" and free again after it.
7. **Hide recommendations** (`hide.*` switches), on a page loaded after turning a switch on. Selectors
   were written against known markup without a live check; report any that miss:
   - YouTube: home grid, Shorts shelves, the Shorts guide entry, the related column on a watch
     page and end-screen cards are gone; Subscriptions, search and the player still work.
   - Instagram: Reels and Explore links and the "Suggested for you" header are gone (suggested
     posts in the feed have no stable marker; note what remains).
   - TikTok: For You and Explore links are gone; opening `tiktok.com` or `/foryou` lands on Following.
   - X: the For you tab, trends and who to follow are gone. X has no Following URL: pick
     Following once and X keeps it. On a profile, search or
     notifications page the first tab stays visible.
   - Reddit: Popular links and recommended posts are gone.
   - LinkedIn: nothing changes in the page (D25).
8. **Feature blocks** (`feature.*` switches): `instagram.com/reels/` shows "Reels are off. Your
   messages and posts still work." while DMs and profiles open; likewise `/explore/`,
   `youtube.com/shorts/…`, the YouTube home page, `tiktok.com/`, `x.com/explore`,
   `reddit.com/r/popular` and `/r/all`, `linkedin.com/feed/`. YouTube comments and X For you are
   hidden only. Redirects catch full page loads; in-app navigation is covered by the hidden entry
   points only.
9. **Revoked access:** remove a platform's host permission; its hide CSS stops applying on the next
   page load and blocks stop redirecting. The settings UI (when it lands)
   shows it as needing access, from `accessNeeded()` in `src/focus/access.ts`.
10. **Privacy:** `chrome.storage.local.get()` holds domains, rule and switch ids and timestamps only:
    no URL or path.
11. **Forged block page:** open `blocked.html?d=reddit.com&r=block` by hand (no `n`): it names the
    rule but offers only "Close tab". Embedding it in a frame shows a blank frame.
