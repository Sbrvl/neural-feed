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
9. **Connect to Chrome.** Copy the extension id from `chrome://extensions` (Developer mode),
   paste it in Settings, **Connect**. Check that
   `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.neuralfeed.desktop.json`
   exists with the app's path and `chrome-extension://<id>/`. Once the extension's sync lands,
   it pulls the app's events; until then, test the host by hand (below).
10. **Sync after Chrome was closed.** Quit Chrome, use an editor for five minutes, open Chrome.
    The extension receives those minutes on its next pull.
11. **Launch at login.** Log out and in: the menu bar icon is back. Turn **Start at login** off in
    Settings, log out and in: it does not start.
12. **Quit and uninstall** as in `docs/desktop.md`.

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
