# Privacy policy

NeuralFeed is a free, open-source browser extension. It has no accounts, no analytics and no advertising. This policy describes exactly what it handles.

## What the extension processes

| Data | When | Where it goes | How long |
|---|---|---|---|
| Video and audio of one tab | Only while you run a session you started, in the tab you started it in | Only to the inference server URL you configured | The server deletes each clip after scoring it |
| A random clip id | With each clip | Same server | Used to deduplicate retries; kept in server memory for at most one hour |
| Recorded clips waiting to upload | While the server is busy or unreachable | Your browser's IndexedDB, at most five clips | Until uploaded, or deleted once ten minutes have passed since it was queued (checked whenever a session runs), or by Delete everything |
| Analysis results (numbers) | After each clip | Your browser's IndexedDB | Until you delete them |
| Settings (mode, server URL, API key) | When you save them | `chrome.storage.local` on your device | Until you change or remove them |

In demo mode, the default, nothing is sent anywhere.

## What it never does

- It never sends page URLs, account names, comments or browsing history.
- It never records a tab you did not start a session in, and stops when that tab leaves a supported site, closes, or after 20 minutes.
- It has no analytics, telemetry, crash reporting or third-party scripts, and loads no remote fonts or code.
- It never sells or transfers data, and never uses it for advertising or credit decisions.

## The server

The server is chosen by you. If you run it yourself, you control it. The reference service in this repository writes each clip to a private temporary directory, deletes it before responding, does not log clip content, and keeps only scores in memory for at most one hour. If you point the extension at someone else's server, their own policy applies; the host (for example a cloud provider) may keep standard access logs such as IP addresses.

## Your controls

- Stop a session at any time from the popup or with Alt+Shift+R.
- Export or delete all results from Dashboard → Data.
- Uninstalling the extension removes all local data.

## Chrome Web Store

NeuralFeed's use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. Website content is used only to provide the single feature described above.

## Contact

Questions or concerns: open an issue, or report privately as described in [SECURITY.md](../SECURITY.md).
