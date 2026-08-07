use crate::db;
use crate::tracker::{Shared, Snapshot};
use chrono::{Datelike, Duration as ChronoDuration, Local, NaiveDate};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn day_bounds(date: NaiveDate) -> (i64, i64) {
    let start = date
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_local_timezone(Local)
        .unwrap()
        .timestamp();
    (start, start + 86400)
}

fn parse_date(s: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(err)
}

// ---------- output shapes ----------

#[derive(Serialize)]
pub struct SessionOut {
    pub app_id: i64,
    pub start: i64,
    pub end: i64,
    pub is_focus: bool,
    pub live: bool,
}

#[derive(Serialize)]
pub struct AppOut {
    pub id: i64,
    pub name: String,
    pub icon: Option<String>,
    pub category_id: i64,
    pub process_name: String,
}

#[derive(Serialize)]
pub struct CategoryOut {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub is_system: bool,
}

#[derive(Serialize)]
pub struct TodayData {
    pub date: String,
    pub total_secs: i64,
    pub focus_secs: i64,
    pub sessions: Vec<SessionOut>,
    pub app_totals: Vec<(i64, i64)>, // (app_id, secs)
    pub cat_totals: Vec<(i64, i64)>, // (category_id, secs)
    pub first_activity: Option<i64>,
    pub context_switches: i64,
    pub longest_focus_stretch: i64,
    pub apps_used: i64,
}

#[derive(Serialize)]
pub struct DaySummary {
    pub date: String,
    pub total_secs: i64,
    pub focus_secs: i64,
    pub cat_totals: Vec<(i64, i64)>,
}

#[derive(Serialize)]
pub struct AppDetail {
    pub today_secs: i64,
    pub week_secs: i64,
    pub month_secs: i64,
    pub today_sessions: Vec<(i64, i64)>,
    pub longest_today: i64,
    pub longest_ever: i64,
    pub titles: Vec<(String, i64)>, // (title, secs) last 7 days
}

#[derive(Serialize)]
pub struct LimitOut {
    pub id: i64,
    pub kind: String,
    pub target_id: i64,
    pub minutes: i64,
}

#[derive(Serialize)]
pub struct Streaks {
    pub under_target_days: i64,
    pub focus_days: i64,
    pub target_minutes: Option<i64>,
}

// ---------- helpers ----------

/// Sessions overlapping [start, end), clamped, plus the live in-progress session.
fn sessions_in_range(
    conn: &Connection,
    snap: &Snapshot,
    start: i64,
    end: i64,
) -> Vec<SessionOut> {
    let mut out: Vec<SessionOut> = Vec::new();
    let mut stmt = conn
        .prepare(
            "SELECT app_id, start_ts, end_ts, is_focus FROM sessions
             WHERE end_ts > ?1 AND start_ts < ?2 ORDER BY start_ts",
        )
        .unwrap();
    let rows = stmt
        .query_map([start, end], |r| {
            Ok(SessionOut {
                app_id: r.get(0)?,
                start: r.get::<_, i64>(1)?,
                end: r.get::<_, i64>(2)?,
                is_focus: r.get::<_, i64>(3)? != 0,
                live: false,
            })
        })
        .unwrap();
    for s in rows.flatten() {
        out.push(SessionOut {
            start: s.start.max(start),
            end: s.end.min(end),
            ..s
        });
    }
    // Live session from the tracker snapshot.
    if snap.state == "active" {
        if let (Some(app_id), Some(s_start)) = (snap.app_id, snap.session_start) {
            let now = Local::now().timestamp();
            let (cs, ce) = (s_start.max(start), now.min(end));
            if ce > cs {
                out.push(SessionOut {
                    app_id,
                    start: cs,
                    end: ce,
                    is_focus: snap.focus_started.is_some(),
                    live: true,
                });
            }
        }
    }
    out
}

fn summarize_day(conn: &Connection, snap: &Snapshot, date: NaiveDate) -> DaySummary {
    let (start, end) = day_bounds(date);
    let sessions = sessions_in_range(conn, snap, start, end);
    let cat_of: HashMap<i64, i64> = app_categories(conn);
    let mut total = 0i64;
    let mut focus = 0i64;
    let mut cats: HashMap<i64, i64> = HashMap::new();
    let focus_cat = focus_category_id(conn);
    for s in &sessions {
        let d = s.end - s.start;
        total += d;
        if s.is_focus {
            focus += d;
            *cats.entry(focus_cat).or_insert(0) += d;
        } else {
            let c = *cat_of.get(&s.app_id).unwrap_or(&0);
            *cats.entry(c).or_insert(0) += d;
        }
    }
    let mut cat_totals: Vec<(i64, i64)> = cats.into_iter().collect();
    cat_totals.sort_by(|a, b| b.1.cmp(&a.1));
    DaySummary {
        date: date.format("%Y-%m-%d").to_string(),
        total_secs: total,
        focus_secs: focus,
        cat_totals,
    }
}

fn app_categories(conn: &Connection) -> HashMap<i64, i64> {
    let mut stmt = conn
        .prepare("SELECT id, category_id FROM apps")
        .unwrap();
    stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
        .unwrap()
        .flatten()
        .collect()
}

fn focus_category_id(conn: &Connection) -> i64 {
    conn.query_row(
        "SELECT id FROM categories WHERE name = ?1",
        params![db::CAT_FOCUS],
        |r| r.get(0),
    )
    .unwrap_or(0)
}

// ---------- commands ----------

#[tauri::command]
pub fn get_snapshot(state: State<Shared>) -> Snapshot {
    state.snapshot.lock().unwrap().clone()
}

#[tauri::command]
pub fn get_today(state: State<Shared>) -> Result<TodayData> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let date = Local::now().date_naive();
    let (start, end) = day_bounds(date);
    let sessions = sessions_in_range(&conn, &snap, start, end);

    let cat_of = app_categories(&conn);
    let focus_cat = focus_category_id(&conn);
    let mut total = 0i64;
    let mut focus = 0i64;
    let mut apps: HashMap<i64, i64> = HashMap::new();
    let mut cats: HashMap<i64, i64> = HashMap::new();
    let mut switches = 0i64;
    let mut last_app: Option<i64> = None;
    let mut longest_focus = 0i64;
    let mut focus_run: (i64, i64) = (0, 0); // (run_start, run_end)

    for s in &sessions {
        let d = s.end - s.start;
        total += d;
        *apps.entry(s.app_id).or_insert(0) += d;
        if s.is_focus {
            focus += d;
            *cats.entry(focus_cat).or_insert(0) += d;
            // Merge focus runs separated by < 90s gaps.
            if focus_run.1 != 0 && s.start - focus_run.1 < 90 {
                focus_run.1 = s.end;
            } else {
                focus_run = (s.start, s.end);
            }
            longest_focus = longest_focus.max(focus_run.1 - focus_run.0);
        } else {
            let c = *cat_of.get(&s.app_id).unwrap_or(&0);
            *cats.entry(c).or_insert(0) += d;
        }
        if let Some(prev) = last_app {
            if prev != s.app_id {
                switches += 1;
            }
        }
        last_app = Some(s.app_id);
    }

    let mut app_totals: Vec<(i64, i64)> = apps.into_iter().collect();
    app_totals.sort_by(|a, b| b.1.cmp(&a.1));
    let mut cat_totals: Vec<(i64, i64)> = cats.into_iter().collect();
    cat_totals.sort_by(|a, b| b.1.cmp(&a.1));

    Ok(TodayData {
        date: date.format("%Y-%m-%d").to_string(),
        total_secs: total,
        focus_secs: focus,
        first_activity: sessions.first().map(|s| s.start),
        apps_used: app_totals.len() as i64,
        context_switches: switches,
        longest_focus_stretch: longest_focus,
        sessions,
        app_totals,
        cat_totals,
    })
}

#[tauri::command]
pub fn get_days(state: State<Shared>, start_date: String, num_days: i64) -> Result<Vec<DaySummary>> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let start = parse_date(&start_date)?;
    let mut out = Vec::new();
    for i in 0..num_days.clamp(1, 62) {
        let date = start + ChronoDuration::days(i);
        out.push(summarize_day(&conn, &snap, date));
    }
    Ok(out)
}

#[tauri::command]
pub fn list_apps(state: State<Shared>) -> Result<Vec<AppOut>> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, display_name, icon, category_id, process_name FROM apps ORDER BY display_name")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(AppOut {
                id: r.get(0)?,
                name: r.get(1)?,
                icon: r.get(2)?,
                category_id: r.get(3)?,
                process_name: r.get(4)?,
            })
        })
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
pub fn set_app_category(state: State<Shared>, app_id: i64, category_id: i64) -> Result<()> {
    let conn = state.db.lock().unwrap();
    conn.execute(
        "UPDATE apps SET category_id = ?1 WHERE id = ?2",
        params![category_id, app_id],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn list_categories(state: State<Shared>) -> Result<Vec<CategoryOut>> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, name, color, is_system FROM categories ORDER BY is_system, name")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CategoryOut {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                is_system: r.get::<_, i64>(3)? != 0,
            })
        })
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
pub fn create_category(state: State<Shared>, name: String, color: String) -> Result<i64> {
    let conn = state.db.lock().unwrap();
    conn.execute(
        "INSERT INTO categories (name, color, is_system) VALUES (?1, ?2, 0)",
        params![name.trim(), color],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_category(
    state: State<Shared>,
    category_id: i64,
    name: String,
    color: String,
) -> Result<()> {
    let conn = state.db.lock().unwrap();
    let is_system: i64 = conn
        .query_row(
            "SELECT is_system FROM categories WHERE id = ?1",
            [category_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if is_system != 0 {
        // System categories keep their name; color is still customizable.
        conn.execute(
            "UPDATE categories SET color = ?1 WHERE id = ?2",
            params![color, category_id],
        )
        .map_err(err)?;
    } else {
        conn.execute(
            "UPDATE categories SET name = ?1, color = ?2 WHERE id = ?3",
            params![name.trim(), color, category_id],
        )
        .map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn delete_category(state: State<Shared>, category_id: i64) -> Result<()> {
    let conn = state.db.lock().unwrap();
    let is_system: i64 = conn
        .query_row(
            "SELECT is_system FROM categories WHERE id = ?1",
            [category_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if is_system != 0 {
        return Err("System categories can't be deleted".into());
    }
    let other: i64 = conn
        .query_row(
            "SELECT id FROM categories WHERE name = ?1",
            params![db::CAT_OTHER],
            |r| r.get(0),
        )
        .map_err(err)?;
    conn.execute(
        "UPDATE apps SET category_id = ?1 WHERE category_id = ?2",
        params![other, category_id],
    )
    .map_err(err)?;
    conn.execute(
        "DELETE FROM limits WHERE kind = 'category' AND target_id = ?1",
        params![category_id],
    )
    .map_err(err)?;
    conn.execute("DELETE FROM categories WHERE id = ?1", params![category_id])
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn get_app_detail(state: State<Shared>, app_id: i64) -> Result<AppDetail> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let today = Local::now().date_naive();
    let (t_start, t_end) = day_bounds(today);
    let week_start = day_bounds(today - ChronoDuration::days(today.weekday().num_days_from_monday() as i64)).0;
    let month_start = day_bounds(today.with_day(1).unwrap()).0;

    let sum_range = |start: i64, end: i64| -> i64 {
        let mut s: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(MIN(end_ts, ?2) - MAX(start_ts, ?1)), 0)
                 FROM sessions WHERE app_id = ?3 AND end_ts > ?1 AND start_ts < ?2",
                params![start, end, app_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if snap.state == "active" && snap.app_id == Some(app_id) {
            if let Some(ss) = snap.session_start {
                let now = Local::now().timestamp();
                let (cs, ce) = (ss.max(start), now.min(end));
                if ce > cs {
                    s += ce - cs;
                }
            }
        }
        s
    };

    let today_sessions: Vec<(i64, i64)> = sessions_in_range(&conn, &snap, t_start, t_end)
        .into_iter()
        .filter(|s| s.app_id == app_id)
        .map(|s| (s.start, s.end))
        .collect();
    let longest_today = today_sessions.iter().map(|(s, e)| e - s).max().unwrap_or(0);
    let longest_ever: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(end_ts - start_ts), 0) FROM sessions WHERE app_id = ?1",
            [app_id],
            |r| r.get(0),
        )
        .unwrap_or(0)
        .max(longest_today);

    let mut stmt = conn
        .prepare(
            "SELECT window_title, SUM(end_ts - start_ts) AS d FROM sessions
             WHERE app_id = ?1 AND start_ts > ?2 AND window_title != ''
             GROUP BY window_title ORDER BY d DESC LIMIT 8",
        )
        .map_err(err)?;
    let titles: Vec<(String, i64)> = stmt
        .query_map(params![app_id, t_end - 7 * 86400], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(err)?
        .flatten()
        .collect();

    Ok(AppDetail {
        today_secs: sum_range(t_start, t_end),
        week_secs: sum_range(week_start, t_end),
        month_secs: sum_range(month_start, t_end),
        today_sessions,
        longest_today,
        longest_ever,
        titles,
    })
}

#[tauri::command]
pub fn list_limits(state: State<Shared>) -> Result<Vec<LimitOut>> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, kind, target_id, minutes FROM limits")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(LimitOut {
                id: r.get(0)?,
                kind: r.get(1)?,
                target_id: r.get(2)?,
                minutes: r.get(3)?,
            })
        })
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
pub fn set_limit(state: State<Shared>, kind: String, target_id: i64, minutes: i64) -> Result<()> {
    if kind != "app" && kind != "category" {
        return Err("kind must be app or category".into());
    }
    let conn = state.db.lock().unwrap();
    conn.execute(
        "INSERT INTO limits (kind, target_id, minutes) VALUES (?1, ?2, ?3)
         ON CONFLICT(kind, target_id) DO UPDATE SET minutes = excluded.minutes, last_notified = NULL",
        params![kind, target_id, minutes],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_limit(state: State<Shared>, limit_id: i64) -> Result<()> {
    let conn = state.db.lock().unwrap();
    conn.execute("DELETE FROM limits WHERE id = ?1", params![limit_id])
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn get_settings(state: State<Shared>) -> Result<HashMap<String, String>> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn.prepare("SELECT key, value FROM settings").map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
pub fn set_setting(state: State<Shared>, key: String, value: String) -> Result<()> {
    {
        let conn = state.db.lock().unwrap();
        db::set_setting(&conn, &key, &value);
    }
    if key == "idle_threshold_secs" {
        if let Ok(v) = value.parse::<u64>() {
            state.idle_threshold_secs.store(v.max(10), Ordering::Relaxed);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_paused(state: State<Shared>, paused: bool) -> Result<()> {
    state.paused.store(paused, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn start_focus(state: State<Shared>) -> Result<i64> {
    let now = Local::now().timestamp();
    *state.focus_started.lock().unwrap() = Some(now);
    Ok(now)
}

#[tauri::command]
pub fn stop_focus(state: State<Shared>) -> Result<()> {
    *state.focus_started.lock().unwrap() = None;
    Ok(())
}

#[tauri::command]
pub fn get_streaks(state: State<Shared>) -> Result<Streaks> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let target: Option<i64> =
        db::get_setting(&conn, "streak_target_minutes").and_then(|v| v.parse().ok());
    let first_day: Option<i64> = conn
        .query_row("SELECT MIN(start_ts) FROM sessions", [], |r| r.get(0))
        .ok()
        .flatten();

    let today = Local::now().date_naive();
    let mut under_target_days = 0i64;
    if let (Some(target), Some(first)) = (target, first_day) {
        let first_date = chrono::DateTime::from_timestamp(first, 0)
            .map(|d| d.with_timezone(&Local).date_naive())
            .unwrap_or(today);
        // Today only counts once it's over; start from yesterday, but if today's
        // total already exceeds the target the streak is 0.
        let today_total = summarize_day(&conn, &snap, today).total_secs;
        if today_total <= target * 60 {
            let mut d = today - ChronoDuration::days(1);
            while d >= first_date {
                if summarize_day(&conn, &snap, d).total_secs <= target * 60 {
                    under_target_days += 1;
                    d -= ChronoDuration::days(1);
                } else {
                    break;
                }
            }
        }
    }

    let mut focus_days = 0i64;
    let has_focus = |date: NaiveDate| -> bool {
        let (s, e) = day_bounds(date);
        let db_focus: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sessions WHERE is_focus = 1 AND end_ts > ?1 AND start_ts < ?2",
                [s, e],
                |r| r.get(0),
            )
            .unwrap_or(0);
        db_focus > 0 || (date == Local::now().date_naive() && snap.focus_started.is_some())
    };
    let mut d = today;
    if !has_focus(d) {
        d -= ChronoDuration::days(1);
    }
    while has_focus(d) {
        focus_days += 1;
        d -= ChronoDuration::days(1);
    }

    Ok(Streaks {
        under_target_days,
        focus_days,
        target_minutes: target,
    })
}

#[tauri::command]
pub fn export_data(state: State<Shared>, format: String, path: String) -> Result<String> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT s.start_ts, s.end_ts, s.is_focus, s.window_title,
                    a.display_name, a.process_name, a.exe_path, c.name
             FROM sessions s
             JOIN apps a ON a.id = s.app_id
             LEFT JOIN categories c ON c.id = a.category_id
             ORDER BY s.start_ts",
        )
        .map_err(err)?;

    #[derive(Serialize)]
    struct Row {
        start: String,
        end: String,
        duration_secs: i64,
        app: String,
        process: String,
        exe_path: String,
        category: String,
        window_title: String,
        is_focus: bool,
    }
    let rows: Vec<Row> = stmt
        .query_map([], |r| {
            let start: i64 = r.get(0)?;
            let end: i64 = r.get(1)?;
            Ok(Row {
                start: fmt_ts(start),
                end: fmt_ts(end),
                duration_secs: end - start,
                is_focus: r.get::<_, i64>(2)? != 0,
                window_title: r.get(3)?,
                app: r.get(4)?,
                process: r.get(5)?,
                exe_path: r.get(6)?,
                category: r.get::<_, Option<String>>(7)?.unwrap_or_default(),
            })
        })
        .map_err(err)?
        .flatten()
        .collect();

    let content = if format == "json" {
        serde_json::to_string_pretty(&rows).map_err(err)?
    } else {
        let mut csv = String::from(
            "start,end,duration_secs,app,process,exe_path,category,window_title,is_focus\n",
        );
        for r in &rows {
            csv.push_str(&format!(
                "{},{},{},{},{},{},{},{},{}\n",
                r.start,
                r.end,
                r.duration_secs,
                csv_escape(&r.app),
                csv_escape(&r.process),
                csv_escape(&r.exe_path),
                csv_escape(&r.category),
                csv_escape(&r.window_title),
                r.is_focus
            ));
        }
        csv
    };
    std::fs::write(&path, content).map_err(err)?;
    Ok(path)
}

fn fmt_ts(ts: i64) -> String {
    chrono::DateTime::from_timestamp(ts, 0)
        .map(|d| d.with_timezone(&Local).format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_default()
}

fn csv_escape(s: &str) -> String {
    if s.contains([',', '"', '\n']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

#[tauri::command]
pub fn clear_all_data(state: State<Shared>) -> Result<()> {
    let conn = state.db.lock().unwrap();
    conn.execute_batch("DELETE FROM sessions; DELETE FROM limits; DELETE FROM apps;")
        .map_err(err)?;
    Ok(())
}
