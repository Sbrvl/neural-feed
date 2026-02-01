//! Native macOS notifications. Reminders (D42) and the evening and weekly summaries go
//! through here, so wording and failure handling live in one place.

use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::error::AppResult;

/// Shows one notification: a short title and one line of behavioural copy.
pub fn send(app: &AppHandle, title: &str, body: &str) -> AppResult<()> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()?;
    tracing::debug!(title, "notification sent");
    Ok(())
}
