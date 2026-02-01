# Privacy policy

NeuralFeed is a free, open-source browser extension. It has no accounts, no servers, no analytics and no advertising. Everything it records stays on your device. This policy describes exactly what it handles.

## What the extension records

It runs only on sites you grant: each of the six feed platforms (YouTube, TikTok, Instagram, LinkedIn, X, Reddit) is a separate optional permission, and "Whole browser" is one more (D23, D35). Nothing runs in incognito windows.

| Data | Where | How long |
|---|---|---|
| Feed items you saw: an item id, platform, format, whether it was followed, suggested, sponsored or searched, a topic, and the author handle | IndexedDB on your device | 30 days |
| Impressions and feed sessions: when, for how long, and whether you expanded an item | IndexedDB | 30 days |
| Visits on other sites: the registrable domain (for example `example.com`), its category, time per mode (create, deep read, learn, scroll, watch, communicate, other), a word-count bucket and a topic | IndexedDB | 30 days |
| Daily rollups: sums and histograms per day, with creators as hashes instead of handles | IndexedDB | Until you uninstall |
| Settings: tracking scope, excluded domains and categories, site rules, feature blocks, block-page overrides | `chrome.storage.local` | Until you change them |

Banking, health and adult sites are excluded by default, and you can exclude any domain.

## What it never records or sends

- No URLs, paths, page titles, post text or keystroke content. Typing is counted, never captured, and password fields are ignored (D22, D34). Page text is classified into a topic in memory, on the device, and dropped.
- Nothing is sent over the network: no analytics, telemetry, crash reports or remote code. The topic model and the site list are bundled with the extension.
- The optional `nativeMessaging` permission is only for NeuralFeed for Mac, which runs on the same computer ([desktop.md](desktop.md)).
- It never sells or transfers data, and never uses it for advertising or credit decisions.

## Earlier versions

NeuralFeed 2 could record a tab you chose and send clips to an inference server you configured. That feature is gone (D30). Updating deletes its stored results, any clips still waiting to upload, and its settings, including the server address and API key.

## Your controls

- Each platform, and the whole browser, is granted in onboarding (coming in the next release); revoking a permission stops tracking there.
- Uninstalling the extension removes all local data.

## Chrome Web Store

NeuralFeed's use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. Website content is used only to provide the features described above.

## Contact

Questions or concerns: open an issue, or report privately as described in [SECURITY.md](../SECURITY.md).
