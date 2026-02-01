//! Chrome native messaging (D36, D44): a two-way, versioned protocol between the app and the
//! extension. Chrome starts this host when the extension calls
//! `chrome.runtime.connectNative('com.neuralfeed.desktop')` and talks to it over stdin and
//! stdout: each message is a 32-bit length in native byte order, then that many bytes of UTF-8
//! JSON. Every message may carry `"v"`; every response carries `"v": PROTOCOL_VERSION`.
//!
//! Extension to app (each gets exactly one response, in order):
//! - `hello {v, extensionVersion?, browserId?}` -> `hello {appVersion, minVersion, maxVersion,
//!   wipeRequested, features}`. `wipeRequested` is true after the user deleted everything in the
//!   app: the extension deletes its own records, then sends `wipe`, which clears it for that
//!   browser (`browserId`, a random id the extension keeps; one per browser profile). `features`
//!   names the optional parts this app takes: `activity` requests, and `reports` (the config's
//!   `weeklyReadout` and `wrapUpAt` settings). An older app leaves it out, and the extension then
//!   never sends them.
//! - `pull {max?}` -> `events {events}`: the oldest unacknowledged DesktopAppEvents, at most
//!   MAX_PULL. They come again until acknowledged, so ingest must be idempotent by id.
//! - `ack {ids}` -> `acked {count}`.
//! - `rollups {rollups: [{day, scope, closed, data}]}` -> `stored {stored, frozen}`. Keyed by day
//!   and scope; the current day is re-sent as it grows; a closed day is frozen.
//! - `summary {day, data}` -> `stored {stored: 1, frozen: 0}`: a raw-free summary of a day.
//! - `activity {days: [{day, sites, sessions}]}` -> `stored {stored, frozen: 0}`: each day's time
//!   per registrable domain by mode, and its feed sessions (see [`crate::activity`]). A day is
//!   replaced whole each time, closed or not.
//! - `config {sinceRevision?, storeId?}` -> `config {revision, storeId, settings, siteRules,
//!   featureBlocks}`, or `unchanged {revision, storeId}` when the extension already has it. The
//!   store id is random per database, so a reset or reinstalled app is told apart by it.
//! - `putConfig {revision, settings, siteRules, featureBlocks}` -> `config {...}`: a config edited
//!   in the extension, stored only when `revision` is higher than the app's (last writer wins by
//!   revision; on a tie the app's copy stays). The answer is the config that won.
//! - `wipe` -> `wiped`: the user deleted everything in the extension. Drops what that browser
//!   sent (rollups and summaries) and the shared browser config, so revisions start again from
//!   1 and no older config can be pushed back. The app's own recorded events stay.
//! - `notify {id, title, body, route}` -> `notified {shown}`: a nudge for the app to post as a
//!   native notification. While the app is running it is queued and the app posts the queue each
//!   second (`shown: true`). Otherwise nothing is stored (`shown: false`) and the extension shows
//!   the nudge in Chrome, so it is never shown twice.
//!
//! App to extension: after the extension has asked for the config once, any newer revision is
//! pushed as an extra `config` message after the next response.
//!
//! Errors are `error {code, message}` and the connection stays open; codes are
//! `malformed`, `unsupported_version`, `invalid`, `too_large` and `internal`. A response over
//! 1 MB comes as `chunk {index, count, data}` messages to join in order.

use std::io::{ErrorKind, Read, Write};

use serde::{Deserialize, Serialize};

use crate::activity::DayActivity;
use crate::model::DesktopAppEvent;
use crate::store::{BrowserConfig, Notification, Rollup, Store};
use crate::{Error, Result};

/// The protocol this host speaks. Bump on a breaking change and keep answering older
/// versions for a release.
pub const PROTOCOL_VERSION: u32 = 1;
/// Chrome's limit for host-to-extension messages; we apply it both ways.
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;
/// Events per pull, well under MAX_MESSAGE_BYTES.
pub const MAX_PULL: usize = 500;
/// Ids per ack.
pub const MAX_ACK: usize = 1_000;
/// The optional requests this app takes, announced in `hello`.
pub const FEATURES: &[&str] = &["activity", "reports"];

#[derive(Debug, Deserialize)]
struct Envelope {
    v: Option<u32>,
    #[serde(flatten)]
    request: Request,
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Hello {
        extension_version: Option<String>,
        /// A random id the extension keeps per browser profile, so a wipe the app asked for
        /// reaches every browser. An older extension sends none and goes as one browser.
        browser_id: Option<String>,
    },
    Pull {
        max: Option<usize>,
    },
    Ack {
        ids: Vec<String>,
    },
    Rollups {
        rollups: Vec<Rollup>,
    },
    Summary {
        day: String,
        data: serde_json::Map<String, serde_json::Value>,
    },
    Activity {
        days: Vec<DayActivity>,
    },
    Config {
        since_revision: Option<i64>,
        /// The store the extension last synced with; another store's revisions don't count.
        store_id: Option<String>,
    },
    /// A nudge to show as a native notification, through the app.
    Notify {
        #[serde(flatten)]
        notification: Notification,
    },
    #[serde(rename = "putConfig")]
    PutConfig {
        revision: i64,
        #[serde(flatten)]
        config: BrowserConfig,
    },
    Wipe,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum Response {
    Hello {
        app_version: &'static str,
        min_version: u32,
        max_version: u32,
        /// The user deleted everything in the app: the extension deletes its copy, then sends
        /// `wipe`.
        wipe_requested: bool,
        features: &'static [&'static str],
    },
    Events {
        events: Vec<DesktopAppEvent>,
    },
    Acked {
        count: usize,
    },
    Stored {
        stored: usize,
        frozen: usize,
    },
    Config {
        revision: i64,
        store_id: String,
        #[serde(flatten)]
        config: BrowserConfig,
    },
    Unchanged {
        revision: i64,
        store_id: String,
    },
    /// `shown`: the app is running and posts it now. Otherwise nothing is stored and the extension
    /// shows it itself.
    Notified {
        shown: bool,
    },
    Wiped,
    Error {
        code: ErrorCode,
        message: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Malformed,
    UnsupportedVersion,
    Invalid,
    TooLarge,
    Internal,
}

#[derive(Serialize)]
struct Outgoing<'a> {
    v: u32,
    #[serde(flatten)]
    response: &'a Response,
}

fn error(code: ErrorCode, message: impl Into<String>) -> Response {
    Response::Error {
        code,
        message: message.into(),
    }
}

/// Reads one framed message. `None` when the stream ends cleanly between messages (Chrome
/// closed the port). A message over MAX_MESSAGE_BYTES is read and thrown away, so the stream
/// stays in step, and reported as `MessageTooLarge`.
pub fn read_message(input: &mut impl Read) -> Result<Option<Vec<u8>>> {
    let mut header = [0u8; 4];
    let mut filled = 0;
    while filled < header.len() {
        match input.read(&mut header[filled..]) {
            Ok(0) if filled == 0 => return Ok(None),
            Ok(0) => return Err(Error::TruncatedMessage),
            Ok(n) => filled += n,
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(error.into()),
        }
    }
    let length = usize::try_from(u32::from_ne_bytes(header)).unwrap_or(usize::MAX);
    if length > MAX_MESSAGE_BYTES {
        let declared = u64::try_from(length).unwrap_or(u64::MAX);
        let skipped = std::io::copy(
            &mut Read::by_ref(input).take(declared),
            &mut std::io::sink(),
        )?;
        if skipped < declared {
            return Err(Error::TruncatedMessage);
        }
        return Err(Error::MessageTooLarge(length));
    }
    let mut body = vec![0u8; length];
    input
        .read_exact(&mut body)
        .map_err(|error| match error.kind() {
            ErrorKind::UnexpectedEof => Error::TruncatedMessage,
            _ => error.into(),
        })?;
    Ok(Some(body))
}

/// Writes one framed message.
pub fn write_message(output: &mut impl Write, message: &impl Serialize) -> Result<()> {
    write_frame(output, &serde_json::to_vec(message)?)
}

fn write_frame(output: &mut impl Write, body: &[u8]) -> Result<()> {
    if body.len() > MAX_MESSAGE_BYTES {
        return Err(Error::MessageTooLarge(body.len()));
    }
    let length = u32::try_from(body.len()).map_err(|_| Error::MessageTooLarge(body.len()))?;
    output.write_all(&length.to_ne_bytes())?;
    output.write_all(body)?;
    output.flush()?;
    Ok(())
}

/// The app's bundle id, to tell whether its window process is running.
pub const APP_BUNDLE_ID: &str = "com.neuralfeed.desktop";
/// Limits of a notification, in characters: a short title and one line.
const MAX_NOTIFICATION_TITLE: usize = 120;
const MAX_NOTIFICATION_BODY: usize = 500;

/// Whether the app's window process is running, so it can post a notification now.
pub fn app_running() -> bool {
    crate::platform::running_apps()
        .iter()
        .any(|app| app.bundle_id == APP_BUNDLE_ID)
}

/// One connection's state: the config revision the extension last received, once it asked.
#[derive(Debug)]
pub struct Session {
    sent_revision: Option<i64>,
    /// The browser that said hello on this connection.
    browser: String,
    /// Asked once per notification; a parameter so tests need no running app.
    app_running: fn() -> bool,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            sent_revision: None,
            browser: String::new(),
            app_running,
        }
    }
}

fn check_notification(notification: &Notification) -> Result<()> {
    let length = |text: &str| text.chars().count();
    let problem = if !(1..=64).contains(&length(&notification.id)) {
        "the id has 1 to 64 characters"
    } else if !(1..=MAX_NOTIFICATION_TITLE).contains(&length(&notification.title)) {
        "the title has 1 to 120 characters"
    } else if !(1..=MAX_NOTIFICATION_BODY).contains(&length(&notification.body)) {
        "the body has 1 to 500 characters"
    } else if !matches!(notification.route.as_str(), "today" | "week") {
        "the route is today or week"
    } else {
        return Ok(());
    };
    Err(Error::InvalidNotification(problem.into()))
}

impl Session {
    /// Answers one message.
    pub fn handle(&mut self, store: &mut Store, message: &[u8], now: i64) -> Response {
        let envelope = match serde_json::from_slice::<Envelope>(message) {
            Ok(envelope) => envelope,
            Err(problem) => {
                tracing::warn!(%problem, "malformed native message");
                return error(
                    ErrorCode::Malformed,
                    format!("malformed request: {problem}"),
                );
            }
        };
        // hello always answers, so an extension on another version learns what this app speaks.
        let is_hello = matches!(envelope.request, Request::Hello { .. });
        if let Some(v) = envelope.v.filter(|&v| v != PROTOCOL_VERSION && !is_hello) {
            return error(
                ErrorCode::UnsupportedVersion,
                format!("protocol {v} is not supported; this app speaks {PROTOCOL_VERSION}"),
            );
        }
        self.answer(store, envelope.request, now)
            .unwrap_or_else(|problem| {
                tracing::error!(%problem, "native request failed");
                let code = match problem {
                    Error::InvalidRollup(_)
                    | Error::InvalidConfig(_)
                    | Error::InvalidActivity(_)
                    | Error::InvalidNotification(_) => ErrorCode::Invalid,
                    _ => ErrorCode::Internal,
                };
                error(code, problem.to_string())
            })
    }

    fn answer(&mut self, store: &mut Store, request: Request, now: i64) -> Result<Response> {
        Ok(match request {
            Request::Hello { browser_id, .. }
                if browser_id.as_ref().is_some_and(|id| {
                    id.is_empty()
                        || id.len() > 64
                        || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                }) =>
            {
                error(
                    ErrorCode::Invalid,
                    "a browser id has 1 to 64 letters, digits or dashes",
                )
            }
            Request::Hello {
                extension_version,
                browser_id,
            } => {
                tracing::info!(?extension_version, "extension connected");
                store.extension_seen(now)?;
                self.browser = browser_id.unwrap_or_default();
                Response::Hello {
                    app_version: env!("CARGO_PKG_VERSION"),
                    min_version: PROTOCOL_VERSION,
                    max_version: PROTOCOL_VERSION,
                    wipe_requested: store.wipe_requested(&self.browser)?,
                    features: FEATURES,
                }
            }
            Request::Pull { max } => Response::Events {
                events: store.pending(max.unwrap_or(MAX_PULL).min(MAX_PULL))?,
            },
            Request::Ack { ids } if ids.len() > MAX_ACK => {
                error(ErrorCode::Invalid, format!("at most {MAX_ACK} ids per ack"))
            }
            Request::Ack { ids } => Response::Acked {
                count: store.ack(&ids, now)?,
            },
            Request::Rollups { rollups } => {
                let stored = store.put_rollups(&rollups, now)?;
                Response::Stored {
                    stored: stored.stored,
                    frozen: stored.frozen,
                }
            }
            Request::Activity { days } => Response::Stored {
                stored: store.put_activity(&days, now)?,
                frozen: 0,
            },
            Request::Summary { day, data } => {
                store.put_summary(&day, &data, now)?;
                Response::Stored {
                    stored: 1,
                    frozen: 0,
                }
            }
            Request::Config {
                since_revision,
                store_id,
            } => {
                let same_store = store_id.is_none_or(|id| id == store.store_id());
                let store_id = store.store_id().to_owned();
                match store.browser_config()? {
                    Some((revision, config)) if since_revision != Some(revision) || !same_store => {
                        self.sent_revision = Some(revision);
                        Response::Config {
                            revision,
                            store_id,
                            config,
                        }
                    }
                    current => {
                        let revision = current.map_or(0, |(revision, _)| revision);
                        self.sent_revision = Some(revision);
                        Response::Unchanged { revision, store_id }
                    }
                }
            }
            Request::Notify { notification } => {
                check_notification(&notification)?;
                // Without the app nothing is stored: the extension shows it in Chrome, and a nudge
                // is never shown twice.
                let shown = (self.app_running)();
                if shown {
                    store.queue_notification(&notification, now)?;
                }
                Response::Notified { shown }
            }
            Request::PutConfig { revision, .. } if revision < 1 => {
                error(ErrorCode::Invalid, "a config revision starts at 1")
            }
            Request::PutConfig { revision, config } => {
                config.validate()?;
                let (revision, config) = store.put_browser_config(revision, &config)?;
                self.sent_revision = Some(revision);
                Response::Config {
                    revision,
                    store_id: store.store_id().to_owned(),
                    config,
                }
            }
            Request::Wipe => {
                store.wipe_browser(&self.browser)?;
                tracing::info!("the extension deleted everything; its data here is gone");
                // Nothing is pushed until the extension asks for the config again.
                self.sent_revision = None;
                Response::Wiped
            }
        })
    }

    /// A newer config to push, if the extension has asked for config before.
    pub fn pending_push(&mut self, store: &Store) -> Result<Option<Response>> {
        let Some(sent) = self.sent_revision else {
            return Ok(None);
        };
        Ok(match store.browser_config()? {
            Some((revision, config)) if revision > sent => {
                self.sent_revision = Some(revision);
                Some(Response::Config {
                    revision,
                    store_id: store.store_id().to_owned(),
                    config,
                })
            }
            _ => None,
        })
    }
}

/// Pieces of a response too large for one message are at most this many bytes of its JSON text,
/// so even fully escaped they stay well under MAX_MESSAGE_BYTES.
pub const CHUNK_BYTES: usize = 256 * 1024;

/// Sends a response. One over MAX_MESSAGE_BYTES (a large config) goes out as consecutive
/// `chunk {index, count, data}` messages; the extension joins `data` in order and parses it.
fn send(output: &mut impl Write, response: &Response) -> Result<()> {
    let text = serde_json::to_string(&Outgoing {
        v: PROTOCOL_VERSION,
        response,
    })?;
    if text.len() <= MAX_MESSAGE_BYTES {
        return write_frame(output, text.as_bytes());
    }
    let pieces = split_utf8(&text, CHUNK_BYTES);
    let count = pieces.len();
    for (index, data) in pieces.into_iter().enumerate() {
        let chunk = serde_json::json!({
            "v": PROTOCOL_VERSION, "type": "chunk", "index": index, "count": count, "data": data,
        });
        write_message(output, &chunk)?;
    }
    Ok(())
}

/// Splits text into pieces of at most `max` bytes, on character boundaries.
fn split_utf8(text: &str, max: usize) -> Vec<&str> {
    let mut pieces = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        let mut end = max.min(rest.len());
        while !rest.is_char_boundary(end) {
            end -= 1;
        }
        let (piece, tail) = rest.split_at(end);
        pieces.push(piece);
        rest = tail;
    }
    pieces
}

/// Serves requests until Chrome closes the port.
pub fn serve(
    store: &mut Store,
    input: &mut impl Read,
    output: &mut impl Write,
    now: impl Fn() -> i64,
) -> Result<()> {
    let mut session = Session::default();
    loop {
        let message = match read_message(input) {
            Ok(Some(message)) => message,
            Ok(None) => break,
            Err(Error::MessageTooLarge(size)) => {
                tracing::warn!(size, "skipped an oversize native message");
                let message =
                    format!("a message of {size} bytes is over the {MAX_MESSAGE_BYTES}-byte limit");
                send(output, &error(ErrorCode::TooLarge, message))?;
                continue;
            }
            Err(problem) => return Err(problem),
        };
        send(output, &session.handle(store, &message, now()))?;
        if let Some(push) = session.pending_push(store)? {
            send(output, &push)?;
        }
    }
    tracing::info!("chrome closed the native messaging port");
    Ok(())
}

/// The host's entry point: the shared store over stdin and stdout.
pub fn run_stdio() -> Result<()> {
    let mut store = Store::open(&crate::paths::db_path()?)?;
    serve(
        &mut store,
        &mut std::io::stdin().lock(),
        &mut std::io::stdout().lock(),
        crate::now_ms,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Category, Mode};
    use serde_json::{Value, json};
    use std::collections::BTreeMap;
    use std::io::Cursor;

    fn frame(body: &[u8]) -> Vec<u8> {
        let mut out = u32::try_from(body.len()).unwrap().to_ne_bytes().to_vec();
        out.extend_from_slice(body);
        out
    }

    fn frames(messages: &[Value]) -> Vec<u8> {
        messages
            .iter()
            .flat_map(|m| frame(&serde_json::to_vec(m).unwrap()))
            .collect()
    }

    fn responses(bytes: Vec<u8>) -> Vec<Value> {
        let mut cursor = Cursor::new(bytes);
        let mut out = Vec::new();
        while let Some(message) = read_message(&mut cursor).unwrap() {
            out.push(serde_json::from_slice(&message).unwrap());
        }
        out
    }

    fn run(store: &mut Store, messages: &[Value]) -> Vec<Value> {
        let mut output = Vec::new();
        serve(
            store,
            &mut Cursor::new(frames(messages)),
            &mut output,
            || 5_000,
        )
        .unwrap();
        responses(output)
    }

    #[test]
    fn hello_asks_for_a_wipe_the_app_requested_until_the_extension_wipes() {
        let mut store = Store::open_in_memory().unwrap();
        let hello = json!({"v": 1, "type": "hello", "extensionVersion": "3.0.0"});
        let out = run(&mut store, std::slice::from_ref(&hello));
        assert_eq!(out[0]["wipeRequested"], false);
        assert_eq!(store.extension_seen_at().unwrap(), Some(5_000));

        store.wipe_all().unwrap();
        let out = run(
            &mut store,
            &[hello.clone(), json!({"v": 1, "type": "wipe"})],
        );
        assert_eq!(out[0]["wipeRequested"], true);
        assert_eq!(out[1]["type"], "wiped");
        assert_eq!(run(&mut store, &[hello])[0]["wipeRequested"], false);
    }

    #[test]
    fn each_browser_is_asked_to_wipe_until_it_does() {
        let mut store = Store::open_in_memory().unwrap();
        let hello = |id: &str| json!({"v": 1, "type": "hello", "browserId": id});
        run(&mut store, &[hello("chrome"), hello("brave")]);
        store.wipe_all().unwrap();
        let out = run(
            &mut store,
            &[hello("chrome"), json!({"v": 1, "type": "wipe"})],
        );
        assert_eq!(out[1]["type"], "wiped");
        assert_eq!(
            run(&mut store, &[hello("chrome")])[0]["wipeRequested"],
            false
        );
        assert_eq!(run(&mut store, &[hello("brave")])[0]["wipeRequested"], true);
        assert_eq!(run(&mut store, &[hello("not/an id")])[0]["code"], "invalid");
    }

    #[test]
    fn framing_round_trips() {
        let mut buffer = Vec::new();
        write_message(&mut buffer, &json!({"type": "pull"})).unwrap();
        write_message(&mut buffer, &json!({"type": "ack", "ids": ["a"]})).unwrap();
        assert_eq!(&buffer[..4], &15u32.to_ne_bytes());
        assert_eq!(
            responses(buffer),
            vec![
                json!({"type": "pull"}),
                json!({"type": "ack", "ids": ["a"]})
            ]
        );
    }

    #[test]
    fn an_oversize_inbound_message_is_skipped_and_the_session_continues() {
        let mut store = Store::open_in_memory().unwrap();
        let size = MAX_MESSAGE_BYTES + 1;
        let mut input = u32::try_from(size).unwrap().to_ne_bytes().to_vec();
        input.extend(std::iter::repeat_n(b' ', size));
        input.extend(frame(br#"{"type":"pull"}"#));
        let mut output = Vec::new();
        serve(&mut store, &mut Cursor::new(input), &mut output, || 0).unwrap();
        let out = responses(output);
        assert_eq!(out[0]["code"], "too_large");
        assert_eq!(out[1]["type"], "events");

        // A body cut short can't be skipped: the stream is broken.
        let header = u32::try_from(size).unwrap().to_ne_bytes();
        let result = read_message(&mut Cursor::new(header.to_vec()));
        assert!(matches!(result, Err(Error::TruncatedMessage)));
        let huge = "x".repeat(MAX_MESSAGE_BYTES);
        assert!(matches!(
            write_message(&mut Vec::new(), &huge),
            Err(Error::MessageTooLarge(_))
        ));
    }

    #[test]
    fn a_large_config_goes_out_in_chunks_under_the_limit() {
        let mut store = Store::open_in_memory().unwrap();
        let rule = json!({"domain": "example.com", "note": "é".repeat(200)});
        let config = BrowserConfig {
            settings: serde_json::Map::new(),
            site_rules: vec![rule; 6_000],
            feature_blocks: BTreeMap::new(),
        };
        store.set_browser_config(&config).unwrap();
        let mut output = Vec::new();
        serve(
            &mut store,
            &mut Cursor::new(frame(br#"{"type":"config"}"#)),
            &mut output,
            || 0,
        )
        .unwrap();

        let mut cursor = Cursor::new(output);
        let mut joined = String::new();
        let mut count = 0;
        while let Some(message) = read_message(&mut cursor).unwrap() {
            assert!(message.len() <= MAX_MESSAGE_BYTES);
            let chunk: Value = serde_json::from_slice(&message).unwrap();
            assert_eq!(chunk["type"], "chunk");
            assert_eq!(chunk["index"], count);
            joined.push_str(chunk["data"].as_str().unwrap());
            count += 1;
        }
        assert!(count > 1);
        let whole: Value = serde_json::from_str(&joined).unwrap();
        assert_eq!(whole["type"], "config");
        assert_eq!(whole["siteRules"].as_array().unwrap().len(), 6_000);
    }

    #[test]
    fn split_utf8_keeps_characters_whole() {
        let pieces = split_utf8("aébc", 2);
        assert_eq!(pieces, vec!["a", "é", "bc"]);
        assert_eq!(pieces.concat(), "aébc");
    }

    #[test]
    fn truncated_streams_are_errors_but_a_clean_end_is_not() {
        assert!(
            read_message(&mut Cursor::new(Vec::new()))
                .unwrap()
                .is_none()
        );
        assert!(matches!(
            read_message(&mut Cursor::new(vec![1, 0])),
            Err(Error::TruncatedMessage)
        ));
        let mut short = frame(br#"{"type":"pull"}"#);
        short.truncate(8);
        assert!(matches!(
            read_message(&mut Cursor::new(short)),
            Err(Error::TruncatedMessage)
        ));
    }

    #[test]
    fn malformed_json_and_unknown_versions_get_errors_and_the_session_continues() {
        let mut store = Store::open_in_memory().unwrap();
        let mut input = frame(b"{not json");
        input.extend(frames(&[
            json!({"type": "explode"}),
            json!({"v": 2, "type": "pull"}),
            json!({"v": 1, "type": "pull"}),
        ]));
        let mut output = Vec::new();
        serve(&mut store, &mut Cursor::new(input), &mut output, || 0).unwrap();
        let out = responses(output);
        assert_eq!(out.len(), 4);
        assert_eq!(out[0]["code"], "malformed");
        assert_eq!(out[1]["code"], "malformed");
        assert_eq!(out[2]["code"], "unsupported_version");
        assert_eq!(out[3], json!({"v": 1, "type": "events", "events": []}));
    }

    #[test]
    fn hello_answers_any_version_with_the_supported_range() {
        let mut store = Store::open_in_memory().unwrap();
        let out = run(
            &mut store,
            &[json!({"type": "hello", "v": 7}), json!({"type": "hello"})],
        );
        for reply in out {
            assert_eq!(reply["type"], "hello");
            assert_eq!(reply["minVersion"], 1);
            assert_eq!(reply["maxVersion"], 1);
        }
    }

    #[test]
    fn hello_reports_versions() {
        let mut store = Store::open_in_memory().unwrap();
        let out = run(
            &mut store,
            &[json!({"type": "hello", "v": 1, "extensionVersion": "3.0.0"})],
        );
        assert_eq!(out[0]["type"], "hello");
        assert_eq!(out[0]["minVersion"], 1);
        assert_eq!(out[0]["maxVersion"], 1);
        assert_eq!(out[0]["appVersion"], env!("CARGO_PKG_VERSION"));
        assert_eq!(out[0]["features"], json!(["activity", "reports"]));
    }

    #[test]
    fn activity_replaces_a_day_whole_and_a_bad_one_is_refused() {
        let mut store = Store::open_in_memory().unwrap();
        let day = |domain: &str| json!({"day": "2026-12-19", "sites": [{"domain": domain, "category": "news", "msByMode": {"scroll": 5}}], "sessions": []});
        let out = run(
            &mut store,
            &[
                json!({"v": 1, "type": "activity", "days": [day("a.example")]}),
                json!({"v": 1, "type": "activity", "days": [day("b.example")]}),
                json!({"v": 1, "type": "activity", "days": [day("https://c.example/")]}),
            ],
        );
        assert_eq!(
            out[0],
            json!({"v": 1, "type": "stored", "stored": 1, "frozen": 0})
        );
        assert_eq!(out[2]["code"], "invalid");
        let stored = store.activity_between("2026-12-19", "2026-12-19").unwrap();
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].sites[0].domain, "b.example");
    }

    #[test]
    fn pull_then_ack_over_the_wire() {
        let mut store = Store::open_in_memory().unwrap();
        for start in [0, 1_000, 2_000] {
            store
                .push(
                    &DesktopAppEvent::new(Category::Work, Mode::Create, start, start + 1_000)
                        .unwrap(),
                )
                .unwrap();
        }
        let out = run(
            &mut store,
            &[
                json!({"type": "pull", "max": 2}),
                json!({"type": "ack", "ids": ["desktop-0", "desktop-1000"]}),
                json!({"type": "pull"}),
            ],
        );
        assert_eq!(out[0]["events"].as_array().unwrap().len(), 2);
        assert_eq!(
            out[0]["events"][0],
            json!({"type":"app","id":"desktop-0","appCategory":"work","mode":"create","startedAt":0,"endedAt":1000})
        );
        assert_eq!(out[1], json!({"v": 1, "type": "acked", "count": 2}));
        assert_eq!(out[2]["events"].as_array().unwrap().len(), 1);
        assert_eq!(out[2]["events"][0]["id"], "desktop-2000");
    }

    #[test]
    fn unacked_events_survive_a_disconnect() {
        let mut store = Store::open_in_memory().unwrap();
        store
            .push(&DesktopAppEvent::new(Category::Work, Mode::Create, 0, 1_000).unwrap())
            .unwrap();
        // First connection pulls, then Chrome quits before acknowledging.
        assert_eq!(
            run(&mut store, &[json!({"type": "pull"})])[0]["events"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        store
            .push(&DesktopAppEvent::new(Category::Work, Mode::Create, 1_000, 2_000).unwrap())
            .unwrap();
        // The next connection gets both.
        let out = run(
            &mut store,
            &[
                json!({"type": "pull"}),
                json!({"type": "ack", "ids": ["desktop-0", "desktop-1000"]}),
                json!({"type": "pull"}),
            ],
        );
        assert_eq!(out[0]["events"].as_array().unwrap().len(), 2);
        assert_eq!(out[1]["count"], 2);
        assert_eq!(out[2]["events"], json!([]));
    }

    #[test]
    fn rollups_and_summaries_are_stored() {
        let mut store = Store::open_in_memory().unwrap();
        let out = run(
            &mut store,
            &[
                json!({"type": "rollups", "rollups": [{"day": "2026-12-19", "scope": "web", "closed": true, "data": {"attendedMs": 5}}]}),
                json!({"type": "rollups", "rollups": [{"day": "2026-12-19", "scope": "web", "closed": false, "data": {"attendedMs": 9}}]}),
                json!({"type": "summary", "day": "2026-12-19", "data": {"activeShare": 0.4}}),
                json!({"type": "rollups", "rollups": [{"day": "today", "scope": "web", "closed": false, "data": {}}]}),
            ],
        );
        assert_eq!(out[0]["stored"], 1);
        assert_eq!(
            out[1],
            json!({"v": 1, "type": "stored", "stored": 0, "frozen": 1})
        );
        assert_eq!(out[2]["type"], "stored");
        assert_eq!(out[3]["code"], "invalid");
        assert_eq!(
            store.rollups("2026-12-19").unwrap()[0].data["attendedMs"],
            5
        );
    }

    #[test]
    fn config_is_sent_on_request_and_pushed_when_it_changes() {
        let mut store = Store::open_in_memory().unwrap();
        let config = BrowserConfig {
            settings: serde_json::Map::new(),
            site_rules: vec![],
            feature_blocks: BTreeMap::from([("youtube.shorts".to_owned(), true)]),
        };
        store.set_browser_config(&config).unwrap();

        let mut session = Session::default();
        assert_eq!(
            session.pending_push(&store).unwrap(),
            None,
            "no push before the extension asks"
        );
        let store_id = store.store_id().to_owned();
        let first = session.handle(&mut store, br#"{"type":"config"}"#, 0);
        assert_eq!(
            first,
            Response::Config {
                revision: 1,
                store_id: store_id.clone(),
                config: config.clone()
            }
        );
        let request = json!({"type": "config", "sinceRevision": 1, "storeId": store_id});
        let again = session.handle(&mut store, request.to_string().as_bytes(), 0);
        assert_eq!(
            again,
            Response::Unchanged {
                revision: 1,
                store_id: store_id.clone()
            }
        );
        // The same revision of another store is not this config.
        let other = br#"{"type":"config","sinceRevision":1,"storeId":"another"}"#;
        assert!(matches!(
            session.handle(&mut store, other, 0),
            Response::Config { revision: 1, .. }
        ));
        assert_eq!(session.pending_push(&store).unwrap(), None);

        store.set_browser_config(&config).unwrap();
        assert_eq!(
            session.pending_push(&store).unwrap(),
            Some(Response::Config {
                revision: 2,
                store_id: store_id.clone(),
                config
            })
        );
        assert_eq!(session.pending_push(&store).unwrap(), None);

        let wire = serde_json::to_value(Outgoing {
            v: 1,
            response: &Response::Unchanged {
                revision: 2,
                store_id: "s1".into(),
            },
        })
        .unwrap();
        assert_eq!(
            wire,
            json!({"v": 1, "type": "unchanged", "revision": 2, "storeId": "s1"})
        );
    }

    #[test]
    fn an_extension_edit_is_stored_by_revision_and_not_pushed_back() {
        let mut store = Store::open_in_memory().unwrap();
        let out = run(
            &mut store,
            &[
                json!({"type": "config"}),
                json!({"type": "putConfig", "revision": 1, "settings": {"bedtimeMinute": 1380},
                       "siteRules": [{"id": "r1", "domain": "a.com", "kind": "block", "enabled": true, "createdAt": 1}],
                       "featureBlocks": {"hide.youtube": true}}),
                json!({"type": "putConfig", "revision": 5, "settings": {}, "siteRules": [{"domain": "a.com"}], "featureBlocks": {}}),
                json!({"type": "putConfig", "revision": 1, "settings": {}, "siteRules": [], "featureBlocks": {}}),
                json!({"type": "putConfig", "revision": 0, "settings": {}, "siteRules": [], "featureBlocks": {}}),
                json!({"type": "pull"}),
            ],
        );
        assert_eq!(
            out[0],
            json!({"v": 1, "type": "unchanged", "revision": 0, "storeId": store.store_id()})
        );
        assert_eq!(out[1]["type"], "config");
        assert_eq!(out[1]["revision"], 1);
        assert_eq!(out[1]["siteRules"][0]["domain"], "a.com");
        // A config the extension would refuse is refused here too, and nothing changes.
        assert_eq!(out[2]["code"], "invalid");
        // The tie lost: the answer is the stored copy, not the one sent.
        assert_eq!(out[3]["revision"], 1);
        assert_eq!(out[3]["featureBlocks"], json!({"hide.youtube": true}));
        assert_eq!(out[4]["code"], "invalid");
        // No push of the extension's own edit: the next answer is the pull's.
        assert_eq!(out[5]["type"], "events");
        assert_eq!(out.len(), 6);
    }

    #[test]
    fn a_wipe_drops_what_the_browser_sent_and_the_config_but_keeps_app_events() {
        let mut store = Store::open_in_memory().unwrap();
        let config = BrowserConfig {
            settings: json!({"bedtimeMinute": 1380}).as_object().unwrap().clone(),
            site_rules: vec![],
            feature_blocks: BTreeMap::new(),
        };
        store.set_browser_config(&config).unwrap();
        store.set_browser_config(&config).unwrap();
        store
            .push(&DesktopAppEvent::new(Category::Work, Mode::Create, 1_000, 61_000).unwrap())
            .unwrap();
        let out = run(
            &mut store,
            &[
                json!({"type": "config"}),
                json!({"type": "summary", "day": "2026-12-19", "data": {"activeShare": 0.4}}),
                json!({"type": "activity", "days": [{"day": "2026-12-19", "sites": [], "sessions": []}]}),
                json!({"type": "wipe"}),
                json!({"type": "config"}),
                json!({"type": "putConfig", "revision": 1, "settings": {}, "siteRules": [], "featureBlocks": {}}),
                json!({"type": "pull"}),
            ],
        );
        assert_eq!(out[0]["revision"], 2);
        assert_eq!(out[3], json!({"v": 1, "type": "wiped"}));
        // Revisions start again in a new store: the old config is gone, and a fresh edit at 1 wins.
        assert_eq!(out[4]["type"], "unchanged");
        assert_eq!(out[4]["revision"], 0);
        assert_ne!(out[4]["storeId"], out[0]["storeId"]);
        assert_eq!(out[4]["storeId"], store.store_id());
        assert_eq!(out[5]["revision"], 1);
        assert!(
            store
                .rollups_between("0000-00-00", "9999-99-99")
                .unwrap()
                .is_empty()
        );
        assert!(
            store
                .activity_between("0000-00-00", "9999-99-99")
                .unwrap()
                .is_empty()
        );
        assert_eq!(out[6]["events"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn a_notification_is_queued_only_while_the_app_runs() {
        let mut store = Store::open_in_memory().unwrap();
        let notify = json!({"type": "notify", "id": "n1", "title": "Bedtime",
                            "body": "Feeds after 23:00", "route": "today"});
        let mut running = Session {
            app_running: || true,
            ..Session::default()
        };
        let answer = running.handle(&mut store, notify.to_string().as_bytes(), 1_000);
        assert_eq!(answer, Response::Notified { shown: true });
        let mut stopped = Session {
            app_running: || false,
            ..Session::default()
        };
        assert_eq!(store.take_notifications(0).unwrap().len(), 1);
        // Without the app nothing is queued, so a later start can't show it a second time.
        let answer = stopped.handle(&mut store, notify.to_string().as_bytes(), 1_000);
        assert_eq!(answer, Response::Notified { shown: false });
        assert_eq!(store.take_notifications(0).unwrap(), vec![]);

        for bad in [
            json!({"type": "notify", "id": "", "title": "t", "body": "b", "route": "today"}),
            json!({"type": "notify", "id": "n", "title": "t", "body": "b", "route": "settings"}),
            json!({"type": "notify", "id": "n", "title": "t".repeat(121), "body": "b", "route": "week"}),
            json!({"type": "notify", "id": "n", "title": "t", "body": "", "route": "week"}),
        ] {
            let answer = stopped.handle(&mut store, bad.to_string().as_bytes(), 0);
            assert!(
                matches!(
                    answer,
                    Response::Error {
                        code: ErrorCode::Invalid | ErrorCode::Malformed,
                        ..
                    }
                ),
                "accepted {bad}"
            );
        }
        assert_eq!(store.take_notifications(0).unwrap(), vec![]);
    }

    #[test]
    fn config_wire_shape() {
        let response = Response::Config {
            revision: 3,
            store_id: "s1".into(),
            config: BrowserConfig {
                settings: json!({"scope": "whole_browser"})
                    .as_object()
                    .unwrap()
                    .clone(),
                site_rules: vec![json!({"domain": "example.com"})],
                feature_blocks: BTreeMap::from([("instagram.reels".to_owned(), true)]),
            },
        };
        assert_eq!(
            serde_json::to_value(Outgoing {
                v: 1,
                response: &response
            })
            .unwrap(),
            json!({"v": 1, "type": "config", "revision": 3, "storeId": "s1", "settings": {"scope": "whole_browser"},
                   "siteRules": [{"domain": "example.com"}], "featureBlocks": {"instagram.reels": true}})
        );
    }

    #[test]
    fn too_many_ids_in_one_ack_are_refused() {
        let mut store = Store::open_in_memory().unwrap();
        let ids: Vec<String> = (0..=MAX_ACK).map(|i| i.to_string()).collect();
        let message = serde_json::to_vec(&json!({"type": "ack", "ids": ids})).unwrap();
        assert!(matches!(
            Session::default().handle(&mut store, &message, 0),
            Response::Error {
                code: ErrorCode::Invalid,
                ..
            }
        ));
    }
}
