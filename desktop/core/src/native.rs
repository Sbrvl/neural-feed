//! Chrome native messaging (D36). Chrome starts this host when the extension calls
//! `chrome.runtime.connectNative('com.neuralfeed.desktop')` and talks to it over stdin and
//! stdout: each message is a 32-bit length in native byte order, then that many bytes of UTF-8
//! JSON.
//!
//! Requests and responses:
//! - `{"type":"pull","max":200}` returns `{"type":"events","events":[DesktopAppEvent...]}`,
//!   the oldest unacknowledged events (at most MAX_PULL, `max` optional).
//! - `{"type":"ack","ids":["desktop-..."]}` returns `{"type":"acked","count":n}`. Until an event
//!   is acknowledged it is sent again on every pull, so ingest must be idempotent by id.
//! - Anything else returns `{"type":"error","message":"..."}` and the connection stays open.

use std::io::{ErrorKind, Read, Write};

use serde::{Deserialize, Serialize};

use crate::model::DesktopAppEvent;
use crate::queue::Queue;
use crate::{Error, Result};

/// Chrome's limit for host-to-extension messages; we apply it both ways.
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;
/// Events per pull, well under MAX_MESSAGE_BYTES.
pub const MAX_PULL: usize = 500;
/// Ids per ack.
pub const MAX_ACK: usize = 1_000;

#[derive(Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Request {
    Pull { max: Option<usize> },
    Ack { ids: Vec<String> },
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Response {
    Events { events: Vec<DesktopAppEvent> },
    Acked { count: usize },
    Error { message: String },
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

/// Answers one request. Bad requests and queue failures become error responses.
pub fn handle(queue: &mut Queue, message: &[u8], now: i64) -> Response {
    let request = match serde_json::from_slice::<Request>(message) {
        Ok(request) => request,
        Err(error) => {
            tracing::warn!(%error, "malformed native message");
            return Response::Error {
                message: format!("malformed request: {error}"),
            };
        }
    };
    let result = match request {
        Request::Pull { max } => queue
            .pending(max.unwrap_or(MAX_PULL).min(MAX_PULL))
            .map(|events| Response::Events { events }),
        Request::Ack { ids } if ids.len() > MAX_ACK => {
            return Response::Error {
                message: format!("at most {MAX_ACK} ids per ack"),
            };
        }
        Request::Ack { ids } => queue.ack(&ids, now).map(|count| Response::Acked { count }),
    };
    result.unwrap_or_else(|error| {
        tracing::error!(%error, "native request failed");
        Response::Error {
            message: error.to_string(),
        }
    })
}

/// Serves requests until Chrome closes the port.
pub fn serve(
    queue: &mut Queue,
    input: &mut impl Read,
    output: &mut impl Write,
    now: impl Fn() -> i64,
) -> Result<()> {
    while let Some(message) = read_message(input)? {
        write_message(output, &handle(queue, &message, now()))?;
    }
    tracing::info!("chrome closed the native messaging port");
    Ok(())
}

/// The host's entry point: the shared queue over stdin and stdout.
pub fn run_stdio() -> Result<()> {
    let mut queue = Queue::open(&crate::paths::queue_path()?)?;
    serve(
        &mut queue,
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
    use std::io::Cursor;

    fn frame(body: &[u8]) -> Vec<u8> {
        let mut out = u32::try_from(body.len()).unwrap().to_ne_bytes().to_vec();
        out.extend_from_slice(body);
        out
    }

    fn responses(bytes: Vec<u8>) -> Vec<Value> {
        let mut cursor = Cursor::new(bytes);
        let mut out = Vec::new();
        while let Some(message) = read_message(&mut cursor).unwrap() {
            out.push(serde_json::from_slice(&message).unwrap());
        }
        out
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
        let mut short = frame(b"{\"type\":\"pull\"}");
        short.truncate(8);
        assert!(matches!(
            read_message(&mut Cursor::new(short)),
            Err(Error::TruncatedMessage)
        ));
    }

    #[test]
    fn malformed_json_gets_an_error_and_the_session_continues() {
        let mut queue = Queue::open_in_memory().unwrap();
        let mut input = frame(b"{not json");
        input.extend(frame(br#"{"type":"explode"}"#));
        input.extend(frame(br#"{"type":"pull"}"#));
        let mut output = Vec::new();
        serve(&mut queue, &mut Cursor::new(input), &mut output, || 0).unwrap();
        let out = responses(output);
        assert_eq!(out.len(), 3);
        assert_eq!(out[0]["type"], "error");
        assert_eq!(out[1]["type"], "error");
        assert_eq!(out[2], json!({"type": "events", "events": []}));
    }

    #[test]
    fn pull_then_ack_over_the_wire() {
        let mut queue = Queue::open_in_memory().unwrap();
        for start in [0, 1_000, 2_000] {
            queue
                .push(
                    &DesktopAppEvent::new(Category::Work, Mode::Create, start, start + 1_000)
                        .unwrap(),
                )
                .unwrap();
        }
        let mut input = frame(br#"{"type":"pull","max":2}"#);
        input.extend(frame(
            br#"{"type":"ack","ids":["desktop-0","desktop-1000"]}"#,
        ));
        input.extend(frame(br#"{"type":"pull"}"#));
        let mut output = Vec::new();
        serve(&mut queue, &mut Cursor::new(input), &mut output, || 5_000).unwrap();
        let out = responses(output);
        assert_eq!(out[0]["events"].as_array().unwrap().len(), 2);
        assert_eq!(
            out[0]["events"][0],
            json!({"type":"app","id":"desktop-0","appCategory":"work","mode":"create","startedAt":0,"endedAt":1000})
        );
        assert_eq!(out[1], json!({"type": "acked", "count": 2}));
        assert_eq!(out[2]["events"].as_array().unwrap().len(), 1);
        assert_eq!(out[2]["events"][0]["id"], "desktop-2000");
    }

    #[test]
    fn too_many_ids_in_one_ack_are_refused() {
        let mut queue = Queue::open_in_memory().unwrap();
        let ids: Vec<String> = (0..=MAX_ACK).map(|i| i.to_string()).collect();
        let message = serde_json::to_vec(&json!({"type": "ack", "ids": ids})).unwrap();
        assert!(matches!(
            handle(&mut queue, &message, 0),
            Response::Error { .. }
        ));
    }
}
