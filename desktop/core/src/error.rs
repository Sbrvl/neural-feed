use std::path::{Path, PathBuf};

/// Everything the core can fail with.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("invalid JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("could not read {path}: {source}")]
    File {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("{path} is not valid JSON ({source}); delete it and connect again")]
    Manifest {
        path: PathBuf,
        source: serde_json::Error,
    },
    #[error("invalid app list {path}: {source}")]
    Catalogue {
        path: PathBuf,
        source: serde_json::Error,
    },
    #[error("a native message of {0} bytes is over the limit")]
    MessageTooLarge(usize),
    #[error("the native message stream ended inside a message")]
    TruncatedMessage,
    #[error("no per-user data directory on this system")]
    NoDataDir,
    #[error("{0:?} is not a Chrome extension id (32 letters a to p)")]
    InvalidExtensionId(String),
    #[error("{0} is not supported on this platform")]
    Unsupported(&'static str),
    #[error("invalid notification: {0}")]
    InvalidNotification(String),
    #[error("invalid browser config: {0}")]
    InvalidConfig(String),
    #[error("invalid sites or sessions for {0}")]
    InvalidActivity(String),
    #[error("invalid rollup or summary key {0:?}")]
    InvalidRollup(String),
    #[error("unknown {kind} {value:?} in the database")]
    CorruptRow { kind: &'static str, value: String },
}

pub type Result<T, E = Error> = std::result::Result<T, E>;

impl Error {
    /// A short sentence for the panel about a user file that could not be used.
    pub fn file_notice(&self, path: &Path) -> String {
        let name = path.file_name().map_or_else(
            || path.display().to_string(),
            |name| name.to_string_lossy().into_owned(),
        );
        match self {
            Self::Catalogue { source, .. } | Self::Json(source) => {
                format!(
                    "{name} has an error at line {}; using defaults",
                    source.line()
                )
            }
            _ => format!("{name} could not be read; using defaults"),
        }
    }
}
