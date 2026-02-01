//! Chrome native messaging (D36, D44): a two-way, versioned protocol between the app and the
//! extension. Chrome starts this host when the extension calls
//! `chrome.runtime.connectNative('com.neuralfeed.desktop')` and talks to it over stdin and
//! stdout: each message is a 32-bit length in native byte order, then that many bytes of UTF-8
//! JSON. Every message may carry `"v"`; every response carries `"v": PROTOCOL_VERSION`.
//!
//! Extension to app (each gets exactly one response, in order):
//! - `hello {v, extensionVersion?}` -> `hello {appVersion, minVersion, maxVersion}`.
//! - `pull {max?}` -> `events {events}`: the oldest unacknowledged DesktopAppEvents, at most
//!   MAX_PULL. They come again until acknowledged, so ingest must be idempotent by id.
//! - `ack {ids}` -> `acked {count}`.
//! - `rollups {rollups: [{day, scope, closed, data}]}` -> `stored {stored, frozen}`. Keyed by day
//!   and scope; the current day is re-sent as it grows; a closed day is frozen.
//! - `summary {day, data}` -> `stored {stored: 1, frozen: 0}`: a raw-free summary of a day.
//! - `config {sinceRevision?}` -> `config {revision, settings, siteRules, featureBlocks}`, or
//!   `unchanged {revision}` when the extension already has it.
//!
//! App to extension: after the extension has asked for the config once, any newer revision is
//! pushed as an extra `config` message after the next response.
//!
//! Errors are `error {code, message}` and the connection stays open; codes are
//! `malformed`, `unsupported_version`, `invalid` and `internal`.

use std::io::{ErrorKind, Read, Write};

use serde::{Deserialize, Serialize};

use crate::model::DesktopAppEvent;
use crate::store::{BrowserConfig, Rollup, Store};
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
    Config {
        since_revision: Option<i64>,
    },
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
        #[serde(flatten)]
        config: BrowserConfig,
    },
    Unchanged {
        revision: i64,
    },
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
/// closed the port). A declared length over MAX_MESSAGE_BYTES is an error: the rest of the stream
/// can't be trusted.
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
    let body = serde_json::to_vec(message)?;
    if body.len() > MAX_MESSAGE_BYTES {
        return Err(Error::MessageTooLarge(body.len()));
    }
    let length = u32::try_from(body.len()).map_err(|_| Error::MessageTooLarge(body.len()))?;
    output.write_all(&length.to_ne_bytes())?;
    output.write_all(&body)?;
    output.flush()?;
    Ok(())
}

/// One connection's state: the config revision the extension last received, once it asked.
#[derive(Debug, Default)]
pub struct Session {
    sent_revision: Option<i64>,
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
                    Error::InvalidRollup(_) => ErrorCode::Invalid,
                    _ => ErrorCode::Internal,
                };
                error(code, problem.to_string())
            })
    }

    fn answer(&mut self, store: &mut Store, request: Request, now: i64) -> Result<Response> {
        Ok(match request {
            Request::Hello { extension_version } => {
                tracing::info!(?extension_version, "extension connected");
                Response::Hello {
                    app_version: env!("CARGO_PKG_VERSION"),
                    min_version: PROTOCOL_VERSION,
                    max_version: PROTOCOL_VERSION,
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
            Request::Summary { day, data } => {
                store.put_summary(&day, &data, now)?;
                Response::Stored {
                    stored: 1,
                    frozen: 0,
                }
            }
            Request::Config { since_revision } => match store.browser_config()? {
                Some((revision, config)) if since_revision != Some(revision) => {
                    self.sent_revision = Some(revision);
                    Response::Config { revision, config }
                }
                current => {
                    let revision = current.map_or(0, |(revision, _)| revision);
                    self.sent_revision = Some(revision);
                    Response::Unchanged { revision }
                }
            },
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
                Some(Response::Config { revision, config })
            }
            _ => None,
        })
    }
}

fn send(output: &mut impl Write, response: &Response) -> Result<()> {
    write_message(
        output,
        &Outgoing {
            v: PROTOCOL_VERSION,
            response,
        },
    )
}

/// Serves requests until Chrome closes the port.
pub fn serve(
    store: &mut Store,
    input: &mut impl Read,
    output: &mut impl Write,
    now: impl Fn() -> i64,
) -> Result<()> {
    let mut session = Session::default();
    while let Some(message) = read_message(input)? {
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
    fn oversize_messages_are_rejected_both_ways() {
        let header = u32::try_from(MAX_MESSAGE_BYTES + 1).unwrap().to_ne_bytes();
        let result = read_message(&mut Cursor::new(header.to_vec()));
        assert!(matches!(result, Err(Error::MessageTooLarge(n)) if n == MAX_MESSAGE_BYTES + 1));
        let huge = "x".repeat(MAX_MESSAGE_BYTES);
        assert!(matches!(
            write_message(&mut Vec::new(), &huge),
            Err(Error::MessageTooLarge(_))
        ));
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
        let first = session.handle(&mut store, br#"{"type":"config"}"#, 0);
        assert_eq!(
            first,
            Response::Config {
                revision: 1,
                config: config.clone()
            }
        );
        let again = session.handle(&mut store, br#"{"type":"config","sinceRevision":1}"#, 0);
        assert_eq!(again, Response::Unchanged { revision: 1 });
        assert_eq!(session.pending_push(&store).unwrap(), None);

        store.set_browser_config(&config).unwrap();
        assert_eq!(
            session.pending_push(&store).unwrap(),
            Some(Response::Config {
                revision: 2,
                config
            })
        );
        assert_eq!(session.pending_push(&store).unwrap(), None);

        let wire = serde_json::to_value(Outgoing {
            v: 1,
            response: &Response::Unchanged { revision: 2 },
        })
        .unwrap();
        assert_eq!(wire, json!({"v": 1, "type": "unchanged", "revision": 2}));
    }

    #[test]
    fn config_wire_shape() {
        let response = Response::Config {
            revision: 3,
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
            json!({"v": 1, "type": "config", "revision": 3, "settings": {"scope": "whole_browser"},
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
