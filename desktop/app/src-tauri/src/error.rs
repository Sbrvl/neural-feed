use serde::Serializer;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error(transparent)]
    Core(#[from] neuralfeed_desktop_core::Error),
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    #[error("launch at login: {0}")]
    Autostart(#[from] tauri_plugin_autostart::Error),
    #[error("notification: {0}")]
    Notification(#[from] tauri_plugin_notification::Error),
    #[error("a background thread crashed while holding app state")]
    Poisoned,
    #[error("move NeuralFeed to Applications and open it from there first")]
    Misplaced,
    #[error("{0:?} is not a bundle id")]
    InvalidBundleId(String),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

/// Commands send errors to the panel as their message.
impl serde::Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

impl<T> From<std::sync::PoisonError<T>> for AppError {
    fn from(_: std::sync::PoisonError<T>) -> Self {
        Self::Poisoned
    }
}

pub type AppResult<T> = Result<T, AppError>;
