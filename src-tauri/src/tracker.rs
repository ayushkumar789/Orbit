//! Foreground-window polling thread: builds discrete usage sessions and
//! writes them to SQLite on app/title switches and idle transitions.

use crate::db;
use rusqlite::Connection;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
};

pub const POLL_SECS: u64 = 2;
const MIN_SESSION_SECS: i64 = 2;

pub struct Shared {
    pub db: Mutex<Connection>,
    pub paused: AtomicBool,
    pub idle_threshold_secs: AtomicU64,
    /// Unix ts when focus mode started; None when inactive.
    pub focus_started: Mutex<Option<i64>>,
    pub snapshot: Mutex<Snapshot>,
}

#[derive(Clone, Serialize, Default)]
pub struct Snapshot {
    pub state: String, // "active" | "idle" | "paused"
    pub app_id: Option<i64>,
    pub app_name: Option<String>,
    pub app_icon: Option<String>,
    pub window_title: Option<String>,
    pub session_start: Option<i64>,
    pub today_total_secs: i64,
    pub focus_started: Option<i64>,
}

struct Current {
    app_id: i64,
    exe_path: String,
    title: String,
    start: i64,
    is_focus: bool,
    display_name: String,
    icon: Option<String>,
}

fn now_ts() -> i64 {
    chrono::Local::now().timestamp()
}

fn local_midnight_ts() -> i64 {
    chrono::Local::now()
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_local_timezone(chrono::Local)
        .unwrap()
        .timestamp()
}

struct Foreground {
    exe_path: String,
    process_name: String,
    title: String,
}

fn foreground_window() -> Option<Foreground> {
    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut title_buf = [0u16; 512];
        let tlen = GetWindowTextW(hwnd, &mut title_buf);
        let title = String::from_utf16_lossy(&title_buf[..tlen.max(0) as usize]);

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path_buf = [0u16; 1024];
        let mut len = path_buf.len() as u32;
        let res = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(path_buf.as_mut_ptr()),
            &mut len,
        );
        CloseHandle(handle).ok();
        res.ok()?;
        let exe_path = String::from_utf16_lossy(&path_buf[..len as usize]);
        let process_name = std::path::Path::new(&exe_path)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "unknown".into());
        Some(Foreground {
            exe_path,
            process_name,
            title,
        })
    }
}

fn idle_seconds() -> u64 {
    unsafe {
        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut lii).as_bool() {
            let now = GetTickCount();
            (now.wrapping_sub(lii.dwTime) as u64) / 1000
        } else {
            0
        }
    }
}

fn flush(conn: &Connection, cur: &Current, end_ts: i64) {
    if end_ts - cur.start >= MIN_SESSION_SECS {
        db::insert_session(conn, cur.app_id, &cur.title, cur.start, end_ts, cur.is_focus);
    }
}

fn today_total(conn: &Connection, midnight: i64) -> i64 {
    conn.query_row(
        "SELECT COALESCE(SUM(MIN(end_ts, ?1 + 86400) - MAX(start_ts, ?1)), 0)
         FROM sessions WHERE end_ts > ?1 AND start_ts < ?1 + 86400",
        [midnight],
        |r| r.get(0),
    )
    .unwrap_or(0)
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || run(app));
}

fn run(app: AppHandle) {
    let state = app.state::<Shared>();
    let mut current: Option<Current> = None;
    let mut ticks: u64 = 0;

    loop {
        std::thread::sleep(Duration::from_secs(POLL_SECS));
        ticks += 1;
        let now = now_ts();
        let midnight = local_midnight_ts();
        let paused = state.paused.load(Ordering::Relaxed);
        let idle_limit = state.idle_threshold_secs.load(Ordering::Relaxed);
        let idle = idle_seconds();
        let focus_started = *state.focus_started.lock().unwrap();

        let mut snap = Snapshot {
            state: "active".into(),
            focus_started,
            ..Default::default()
        };

        if paused {
            if let Some(cur) = current.take() {
                let conn = state.db.lock().unwrap();
                flush(&conn, &cur, now);
            }
            snap.state = "paused".into();
        } else if idle >= idle_limit {
            if let Some(cur) = current.take() {
                // The session really ended when input stopped, not when we noticed.
                let end = (now - idle as i64).max(cur.start);
                let conn = state.db.lock().unwrap();
                flush(&conn, &cur, end);
            }
            snap.state = "idle".into();
        } else {
            match foreground_window() {
                Some(fg) => {
                    let switched = match &current {
                        Some(cur) => {
                            cur.exe_path != fg.exe_path
                                || cur.title != fg.title
                                || cur.is_focus != focus_started.is_some()
                        }
                        None => true,
                    };
                    if switched {
                        let conn = state.db.lock().unwrap();
                        if let Some(cur) = current.take() {
                            flush(&conn, &cur, now);
                        }
                        let app_id = db::upsert_app(&conn, &fg.exe_path, &fg.process_name);
                        let (display_name, icon): (String, Option<String>) = conn
                            .query_row(
                                "SELECT display_name, icon FROM apps WHERE id = ?1",
                                [app_id],
                                |r| Ok((r.get(0)?, r.get(1)?)),
                            )
                            .unwrap_or((fg.process_name.clone(), None));
                        current = Some(Current {
                            app_id,
                            exe_path: fg.exe_path,
                            title: fg.title,
                            start: now,
                            is_focus: focus_started.is_some(),
                            display_name,
                            icon,
                        });
                    }
                }
                None => {
                    if let Some(cur) = current.take() {
                        let conn = state.db.lock().unwrap();
                        flush(&conn, &cur, now);
                    }
                }
            }
        }

        // Build snapshot + periodic limit check.
        {
            let conn = state.db.lock().unwrap();
            let mut total = today_total(&conn, midnight);
            if let Some(cur) = &current {
                total += now - cur.start.max(midnight);
                snap.app_id = Some(cur.app_id);
                snap.app_name = Some(cur.display_name.clone());
                snap.app_icon = cur.icon.clone();
                snap.window_title = Some(cur.title.clone());
                snap.session_start = Some(cur.start);
            }
            snap.today_total_secs = total;

            if ticks % 15 == 0 {
                check_limits(&app, &conn, midnight, current.as_ref(), now);
            }
        }

        *state.snapshot.lock().unwrap() = snap.clone();
        app.emit("orbit://snapshot", &snap).ok();
    }
}

/// Fire a single notification per limit per day when today's usage crosses it.
fn check_limits(
    app: &AppHandle,
    conn: &Connection,
    midnight: i64,
    current: Option<&Current>,
    now: i64,
) {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let mut stmt = match conn.prepare(
        "SELECT id, kind, target_id, minutes FROM limits
         WHERE last_notified IS NULL OR last_notified != ?1",
    ) {
        Ok(s) => s,
        Err(_) => return,
    };
    let limits: Vec<(i64, String, i64, i64)> = stmt
        .query_map([&today], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default();

    for (limit_id, kind, target_id, minutes) in limits {
        let (mut secs, label): (i64, String) = if kind == "app" {
            let secs = conn
                .query_row(
                    "SELECT COALESCE(SUM(MIN(end_ts, ?1 + 86400) - MAX(start_ts, ?1)), 0)
                     FROM sessions WHERE app_id = ?2 AND end_ts > ?1 AND start_ts < ?1 + 86400",
                    [midnight, target_id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let name = conn
                .query_row(
                    "SELECT display_name FROM apps WHERE id = ?1",
                    [target_id],
                    |r| r.get(0),
                )
                .unwrap_or_else(|_| "App".to_string());
            (secs, name)
        } else {
            let secs = conn
                .query_row(
                    "SELECT COALESCE(SUM(MIN(s.end_ts, ?1 + 86400) - MAX(s.start_ts, ?1)), 0)
                     FROM sessions s JOIN apps a ON a.id = s.app_id
                     WHERE a.category_id = ?2 AND s.end_ts > ?1 AND s.start_ts < ?1 + 86400
                       AND s.is_focus = 0",
                    [midnight, target_id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let name = conn
                .query_row(
                    "SELECT name FROM categories WHERE id = ?1",
                    [target_id],
                    |r| r.get(0),
                )
                .unwrap_or_else(|_| "Category".to_string());
            (secs, name)
        };
        // Include the in-progress session.
        if let Some(cur) = current {
            let matches = match kind.as_str() {
                "app" => cur.app_id == target_id,
                _ => conn
                    .query_row(
                        "SELECT category_id FROM apps WHERE id = ?1",
                        [cur.app_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .map(|c| c == target_id)
                    .unwrap_or(false),
            };
            if matches {
                secs += now - cur.start.max(midnight);
            }
        }

        if secs >= minutes * 60 {
            app.notification()
                .builder()
                .title("Orbit — time limit reached")
                .body(format!(
                    "You've spent {} on {} today (limit: {}).",
                    fmt_dur(secs),
                    label,
                    fmt_dur(minutes * 60)
                ))
                .show()
                .ok();
            conn.execute(
                "UPDATE limits SET last_notified = ?1 WHERE id = ?2",
                rusqlite::params![today, limit_id],
            )
            .ok();
        }
    }
}

fn fmt_dur(secs: i64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    if h > 0 {
        format!("{}h {}m", h, m)
    } else {
        format!("{}m", m)
    }
}
