//! The only part of the backend that knows which OS it's running on.
//!
//! Everything above this line — the session state machine, database,
//! categories, limits, streaks, insights, updater — is plain portable Rust.
//! Each platform module supplies the same three things, so adding a platform
//! means implementing this interface and nothing else.

/// The app currently in front, however the platform reports it.
pub struct Foreground {
    /// Canonical on-disk identity. The `.exe` on Windows, the `.app` bundle on
    /// macOS — whatever `appinfo` needs to resolve a name and icon from.
    pub exe_path: String,
    pub process_name: String,
    pub title: String,
}

/// Why tracking can't run, when it can't. `None` means everything is fine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionGap {
    /// macOS: Accessibility not granted — no foreground app at all.
    Accessibility,
    /// macOS: Screen Recording not granted — apps resolve, window titles don't.
    ScreenRecording,
}

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::{foreground_window, idle_seconds};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::{foreground_window, idle_seconds};

/// What the app still needs the user to grant. Always empty on Windows, which
/// hands this data to any process for free.
#[cfg(target_os = "windows")]
pub fn missing_permissions() -> Vec<PermissionGap> {
    Vec::new()
}

#[cfg(target_os = "macos")]
pub use macos::missing_permissions;

/// Opens the OS settings page where the user grants the permission.
#[cfg(target_os = "windows")]
pub fn open_permission_settings(_gap: PermissionGap) {}

#[cfg(target_os = "macos")]
pub use macos::open_permission_settings;
