# Security policy

## Supported versions

Only the latest commit on `main` is supported. There are no releases yet.

## Reporting a vulnerability

Report privately through GitHub: open this repository's **Security** tab and click **Report a vulnerability** (private vulnerability reporting is on). Please do not open a public issue.

We aim to acknowledge reports within 72 hours and to fix critical issues within 30 days. This is a volunteer project, so these are targets, not guarantees.

**In scope:** the Chrome extension, the Mac app (including its native messaging host), the shared packages, and the build and CI configuration.
**Out of scope:** the platforms and sites the extension runs on. Report those upstream.

Useful areas to look at: the extension's batch validation (`extension/src/background/ingest.ts`), the native messaging protocol (`desktop/core/src/native.rs`), and anything that could make either part store a URL, page text or keystrokes, or send data off the device.

We will not pursue legal action against good-faith research that respects user privacy, avoids service disruption, and gives us reasonable time to fix the issue before disclosure.
