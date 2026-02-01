# Security policy

## Supported versions

Only the latest commit on `main` and the latest release are supported.

## Reporting a vulnerability

Report privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue.

We aim to acknowledge reports within 72 hours and to fix critical issues within 30 days. This is a volunteer project, so these are targets, not guarantees.

**In scope:** the browser extension, the inference service in `service/`, and the CI configuration.
**Out of scope:** TRIBE v2 itself, Hugging Face infrastructure, and the video platforms the extension runs on. Report those upstream.

We will not pursue legal action against good-faith research that respects user privacy, avoids service disruption, and gives us reasonable time to fix the issue before disclosure.

## If you run the service yourself

- Set `API_KEY` to a long random value (`openssl rand -hex 32`). The service refuses to start without one unless it runs the mock backend.
- Set `ALLOWED_ORIGINS` to your extension's `chrome-extension://<id>` origin. CORS is not authentication; the key is.
- Serve it over HTTPS and keep rate limits on.

## Data handling

Clips are written to a per-request temporary directory, scored, and deleted before the response is sent. The service stores no video, no URLs, and no user identifiers, and does not log clip content.
