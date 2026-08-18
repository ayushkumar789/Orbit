use crate::db;
use crate::tracker::{Shared, Snapshot};
use chrono::{Datelike, Duration as ChronoDuration, Local, NaiveDate, Timelike};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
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
    /// Set when this row is presented as part of another app (a second install
    /// of the same program, or a helper merged into its parent).
    pub merged_into: Option<i64>,
    /// A Windows shell/host process rather than something deliberately used.
    pub is_background: bool,
    /// Hidden from every list in the UI. Its time still counts everywhere.
    pub hidden: bool,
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

/// A session as the raw log views show it — carries its window title and row id,
/// unlike the lean `SessionOut` the ring renders every poll.
#[derive(Serialize)]
pub struct TimelineSession {
    pub id: i64,
    pub app_id: i64,
    pub start: i64,
    pub end: i64,
    pub is_focus: bool,
    pub title: String,
    pub live: bool,
}

#[derive(Serialize)]
pub struct Insights {
    pub window_days: i64,
    /// Totals over the rolling window and the equally long window before it.
    pub window_secs: i64,
    pub prev_window_secs: i64,
    pub this_month: String,
    pub this_month_secs: i64,
    pub last_month: String,
    pub last_month_secs: i64,
    /// Last month clipped to the same elapsed time, so a partial month compares fairly.
    pub last_month_to_date_secs: i64,
    pub longest_focus_secs: i64,
    pub longest_focus_date: Option<String>,
    pub hour_secs: Vec<i64>,     // 24 buckets over the window
    pub weekday_secs: Vec<i64>,  // 7 buckets, Mon-first, over the window
    pub weekday_days: Vec<i64>,  // days observed per weekday, for averaging
    pub late_night_secs: i64,    // 00:00-05:00 share of the window
    pub top_apps: Vec<(i64, i64, i64)>, // (app_id, days_used, secs) over the window
    pub busiest_day: Option<(String, i64)>,
    pub first_day: Option<String>,
    pub days_tracked: i64,
    pub lifetime_secs: i64,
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

/// Maps every app id to the id it is presented as: duplicate installs and
/// merged helpers resolve to their parent, roots map to themselves. Built once
/// per command and threaded through, since the apps table is tiny but the
/// day-summary path would otherwise re-query it up to 62 times.
fn app_roots(conn: &Connection) -> HashMap<i64, i64> {
    let mut parent: HashMap<i64, i64> = HashMap::new();
    let mut ids: Vec<i64> = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT id, merged_into FROM apps") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?))
        }) {
            for (id, into) in rows.flatten() {
                ids.push(id);
                if let Some(p) = into {
                    parent.insert(id, p);
                }
            }
        }
    }
    let mut roots = HashMap::with_capacity(ids.len());
    for id in ids {
        let mut cur = id;
        // Depth cap so a cycle can never hang a query, however it got there.
        for _ in 0..16 {
            match parent.get(&cur) {
                Some(&p) if p != cur => cur = p,
                _ => break,
            }
        }
        roots.insert(id, cur);
    }
    roots
}

fn root_of(roots: &HashMap<i64, i64>, id: i64) -> i64 {
    *roots.get(&id).unwrap_or(&id)
}

/// Raw app ids whose *presented* app is hidden — hiding a parent hides
/// everything merged into it, since they all surface under the parent's name.
/// These rows are dropped from anything that would print an app name; they are
/// deliberately still counted by totals, category breakdowns and the day ring.
fn hidden_app_ids(conn: &Connection, roots: &HashMap<i64, i64>) -> HashSet<i64> {
    let mut hidden_roots: HashSet<i64> = HashSet::new();
    if let Ok(mut stmt) = conn.prepare("SELECT id FROM apps WHERE hidden = 1") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) {
            for id in rows.flatten() {
                hidden_roots.insert(root_of(roots, id));
            }
        }
    }
    if hidden_roots.is_empty() {
        return HashSet::new();
    }
    roots
        .iter()
        .filter(|(_, root)| hidden_roots.contains(root))
        .map(|(id, _)| *id)
        .collect()
}

/// Sessions overlapping [start, end), clamped, plus the live in-progress
/// session. App ids come back already resolved to their presented identity, so
/// every downstream view (ring, totals, drill-downs) agrees automatically.
fn sessions_in_range(
    conn: &Connection,
    snap: &Snapshot,
    start: i64,
    end: i64,
    roots: &HashMap<i64, i64>,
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
            app_id: root_of(roots, s.app_id),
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
                    app_id: root_of(roots, app_id),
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

fn summarize_day(
    conn: &Connection,
    snap: &Snapshot,
    date: NaiveDate,
    roots: &HashMap<i64, i64>,
) -> DaySummary {
    let (start, end) = day_bounds(date);
    let sessions = sessions_in_range(conn, snap, start, end, roots);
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

/// Every app id presented as `root` — the root itself plus anything merged into
/// it. Used to widen per-app queries so a merged helper's history counts.
fn app_family(roots: &HashMap<i64, i64>, root: i64) -> Vec<i64> {
    let mut family: Vec<i64> = roots
        .iter()
        .filter(|(_, r)| **r == root)
        .map(|(id, _)| *id)
        .collect();
    if family.is_empty() {
        family.push(root);
    }
    family
}

fn placeholders(n: usize) -> String {
    std::iter::repeat("?").take(n).collect::<Vec<_>>().join(",")
}

fn focus_category_id(conn: &Connection) -> i64 {
    conn.query_row(
        "SELECT id FROM categories WHERE name = ?1",
        params![db::CAT_FOCUS],
        |r| r.get(0),
    )
    .unwrap_or(0)
}

/// Walk [start, end) in local-clock hour slices, yielding (local date, hour, secs).
/// Chunking on the local hour keeps histograms honest across day and DST edges,
/// and works for half-hour UTC offsets because the boundary is taken from the
/// local minute/second rather than from the raw timestamp.
fn split_local_hours<F: FnMut(NaiveDate, u32, i64)>(start: i64, end: i64, mut f: F) {
    let mut t = start;
    while t < end {
        let Some(dt) = chrono::DateTime::from_timestamp(t, 0) else {
            return;
        };
        let dt = dt.with_timezone(&Local);
        let into_hour = dt.minute() as i64 * 60 + dt.second() as i64;
        let next = (t + (3600 - into_hour)).min(end);
        if next <= t {
            return;
        }
        f(dt.date_naive(), dt.hour(), next - t);
        t = next;
    }
}

fn day_data(
    conn: &Connection,
    snap: &Snapshot,
    date: NaiveDate,
    roots: &HashMap<i64, i64>,
) -> TodayData {
    let (start, end) = day_bounds(date);
    let sessions = sessions_in_range(conn, snap, start, end, roots);

    let cat_of = app_categories(conn);
    let focus_cat = focus_category_id(conn);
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

    // total_secs, cat_totals and the session list keep every app — only the
    // per-app breakdown, which is the thing that prints names, drops hidden
    // ones. apps_used counts the same filtered set so the card and the list
    // can't disagree.
    let hidden = hidden_app_ids(conn, roots);
    let mut app_totals: Vec<(i64, i64)> = apps
        .into_iter()
        .filter(|(id, _)| !hidden.contains(id))
        .collect();
    app_totals.sort_by(|a, b| b.1.cmp(&a.1));
    let mut cat_totals: Vec<(i64, i64)> = cats.into_iter().collect();
    cat_totals.sort_by(|a, b| b.1.cmp(&a.1));

    TodayData {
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
    }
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
    let roots = app_roots(&conn);
    Ok(day_data(&conn, &snap, Local::now().date_naive(), &roots))
}

/// Same shape as `get_today`, for any date on record — history is never pruned,
/// so this reaches back to the first session ever tracked.
#[tauri::command]
pub fn get_day(state: State<Shared>, date: String) -> Result<TodayData> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let roots = app_roots(&conn);
    Ok(day_data(&conn, &snap, parse_date(&date)?, &roots))
}

#[tauri::command]
pub fn get_days(state: State<Shared>, start_date: String, num_days: i64) -> Result<Vec<DaySummary>> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let start = parse_date(&start_date)?;
    let roots = app_roots(&conn);
    let mut out = Vec::new();
    for i in 0..num_days.clamp(1, 62) {
        let date = start + ChronoDuration::days(i);
        out.push(summarize_day(&conn, &snap, date, &roots));
    }
    Ok(out)
}

/// Raw session log, newest first. `before` pages backwards by start timestamp;
/// `day` narrows to a single date. Filters are applied in SQL so search reaches
/// the whole history, not just the page already loaded.
#[tauri::command]
pub fn get_timeline(
    state: State<Shared>,
    day: Option<String>,
    before: Option<i64>,
    limit: i64,
    app_id: Option<i64>,
    category_id: Option<i64>,
    search: Option<String>,
) -> Result<Vec<TimelineSession>> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let limit = limit.clamp(1, 1000);
    let focus_cat = focus_category_id(&conn);
    let roots = app_roots(&conn);

    // App and category filters are expressed against the *presented* identity,
    // so expand them into the raw rows that roll up into it before hitting SQL.
    let mut id_filter: Option<Vec<i64>> = None;
    if let Some(a) = app_id {
        id_filter = Some(app_family(&roots, a));
    }
    if let Some(c) = category_id {
        if c != focus_cat {
            let cat_of = app_categories(&conn);
            let matching: Vec<i64> = roots
                .iter()
                .filter(|(_, root)| cat_of.get(root).is_some_and(|rc| *rc == c))
                .map(|(id, _)| *id)
                .collect();
            id_filter = Some(match id_filter {
                Some(prev) => prev.into_iter().filter(|i| matching.contains(i)).collect(),
                None => matching,
            });
        }
    }
    // Hidden apps are removed in SQL rather than after the fact, so a page of
    // `limit` rows is still a full page of visible ones.
    let hidden = hidden_app_ids(&conn, &roots);
    if !hidden.is_empty() {
        id_filter = Some(match id_filter {
            Some(prev) => prev.into_iter().filter(|i| !hidden.contains(i)).collect(),
            None => roots
                .keys()
                .copied()
                .filter(|i| !hidden.contains(i))
                .collect(),
        });
    }
    if id_filter.as_ref().is_some_and(|v| v.is_empty()) {
        return Ok(Vec::new());
    }

    let day_range = match &day {
        Some(d) => Some(day_bounds(parse_date(d)?)),
        None => None,
    };
    let needle = search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    // p is the app this row is presented as, so a search for "Steam" finds
    // sessions recorded against its merged helper too.
    let mut sql = String::from(
        "SELECT s.id, s.app_id, s.start_ts, s.end_ts, s.is_focus, s.window_title
         FROM sessions s
         JOIN apps a ON a.id = s.app_id
         LEFT JOIN apps p ON p.id = a.merged_into
         WHERE 1 = 1",
    );
    let mut args: Vec<SqlValue> = Vec::new();
    if let Some((d0, d1)) = day_range {
        sql.push_str(" AND s.end_ts > ? AND s.start_ts < ?");
        args.push(d0.into());
        args.push(d1.into());
    }
    if let Some(b) = before {
        sql.push_str(" AND s.start_ts < ?");
        args.push(b.into());
    }
    if let Some(ids) = &id_filter {
        sql.push_str(&format!(" AND s.app_id IN ({})", placeholders(ids.len())));
        args.extend(ids.iter().map(|i| SqlValue::from(*i)));
    }
    // Focus time belongs to the Focus category whatever app produced it.
    if let Some(c) = category_id {
        if c == focus_cat {
            sql.push_str(" AND s.is_focus = 1");
        } else {
            sql.push_str(" AND s.is_focus = 0");
        }
    }
    if let Some(q) = &needle {
        sql.push_str(
            " AND (LOWER(a.display_name) LIKE ?
                   OR LOWER(COALESCE(p.display_name, '')) LIKE ?
                   OR LOWER(s.window_title) LIKE ?)",
        );
        let like = format!("%{}%", q);
        args.push(like.clone().into());
        args.push(like.clone().into());
        args.push(like.into());
    }
    sql.push_str(" ORDER BY s.start_ts DESC LIMIT ?");
    args.push(limit.into());

    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let mut out: Vec<TimelineSession> = stmt
        .query_map(params_from_iter(args), |r| {
            Ok(TimelineSession {
                id: r.get(0)?,
                app_id: root_of(&roots, r.get(1)?),
                start: r.get(2)?,
                end: r.get(3)?,
                is_focus: r.get::<_, i64>(4)? != 0,
                title: r.get(5)?,
                live: false,
            })
        })
        .map_err(err)?
        .flatten()
        .collect();

    // The in-progress session isn't in the table yet; splice it onto the newest
    // page when it passes the same filters.
    if before.is_none() && snap.state == "active" {
        if let (Some(a_id), Some(s_start)) = (snap.app_id, snap.session_start) {
            let now = Local::now().timestamp();
            let (mut cs, mut ce) = (s_start, now);
            if let Some((d0, d1)) = day_range {
                cs = cs.max(d0);
                ce = ce.min(d1);
            }
            let is_focus = snap.focus_started.is_some();
            let title = snap.window_title.clone().unwrap_or_default();
            // Judge the live row by the identity it is presented as, exactly
            // like the stored rows above.
            let presented = root_of(&roots, a_id);
            let (name, cat): (String, i64) = conn
                .query_row(
                    "SELECT display_name, category_id FROM apps WHERE id = ?1",
                    [presented],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .unwrap_or_default();
            let raw_name: String = conn
                .query_row("SELECT display_name FROM apps WHERE id = ?1", [a_id], |r| {
                    r.get(0)
                })
                .unwrap_or_default();
            let cat_ok = match category_id {
                Some(c) if c == focus_cat => is_focus,
                Some(c) => c == cat && !is_focus,
                None => true,
            };
            let search_ok = needle.as_ref().is_none_or(|q| {
                name.to_lowercase().contains(q)
                    || raw_name.to_lowercase().contains(q)
                    || title.to_lowercase().contains(q)
            });
            let app_ok = id_filter.as_ref().is_none_or(|ids| ids.contains(&a_id));
            if ce > cs && cat_ok && search_ok && app_ok {
                out.insert(
                    0,
                    TimelineSession {
                        id: -1,
                        app_id: presented,
                        start: cs,
                        end: ce,
                        is_focus,
                        title,
                        live: true,
                    },
                );
                out.truncate(limit as usize);
            }
        }
    }

    // Clamp stored rows that straddle the requested day.
    if let Some((d0, d1)) = day_range {
        for s in &mut out {
            s.start = s.start.max(d0);
            s.end = s.end.min(d1);
        }
    }
    Ok(out)
}

/// Pattern-level stats: a rolling window for rhythm, calendar months for
/// comparison, and all-time records. Scans the full table — cheap even after
/// years, since sessions are tiny and never pruned.
#[tauri::command]
pub fn get_insights(state: State<Shared>, window_days: i64) -> Result<Insights> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let window_days = window_days.clamp(7, 365);
    let roots = app_roots(&conn);
    let now = Local::now();
    let now_ts = now.timestamp();
    let today = now.date_naive();

    let win_start = day_bounds(today - ChronoDuration::days(window_days - 1)).0;
    let prev_start = day_bounds(today - ChronoDuration::days(window_days * 2 - 1)).0;

    // ── rolling window: hour-of-day and weekday rhythm, app consistency ──
    let mut hour_secs = vec![0i64; 24];
    let mut per_date: HashMap<NaiveDate, i64> = HashMap::new();
    let mut app_days: HashMap<i64, HashSet<NaiveDate>> = HashMap::new();
    let mut app_secs: HashMap<i64, i64> = HashMap::new();
    let mut window_secs = 0i64;
    for s in sessions_in_range(&conn, &snap, win_start, now_ts, &roots) {
        window_secs += s.end - s.start;
        *app_secs.entry(s.app_id).or_insert(0) += s.end - s.start;
        split_local_hours(s.start, s.end, |date, hour, secs| {
            hour_secs[hour as usize] += secs;
            *per_date.entry(date).or_insert(0) += secs;
            app_days.entry(s.app_id).or_default().insert(date);
        });
    }
    let prev_window_secs: i64 = sessions_in_range(&conn, &snap, prev_start, win_start, &roots)
        .iter()
        .map(|s| s.end - s.start)
        .sum();

    let mut weekday_secs = vec![0i64; 7];
    let mut weekday_days = vec![0i64; 7];
    for (date, secs) in &per_date {
        if *secs == 0 {
            continue;
        }
        let w = date.weekday().num_days_from_monday() as usize;
        weekday_secs[w] += secs;
        weekday_days[w] += 1;
    }
    let late_night_secs: i64 = hour_secs[0..5].iter().sum();

    let hidden = hidden_app_ids(&conn, &roots);
    let mut top_apps: Vec<(i64, i64, i64)> = app_secs
        .iter()
        .filter(|(id, _)| !hidden.contains(id))
        .map(|(id, secs)| (*id, app_days.get(id).map_or(0, |d| d.len() as i64), *secs))
        .collect();
    top_apps.sort_by(|a, b| b.1.cmp(&a.1).then(b.2.cmp(&a.2)));
    top_apps.truncate(6);

    // ── this month vs last, with an elapsed-matched comparison ──
    let month_first = today.with_day(1).unwrap();
    let month_start = day_bounds(month_first).0;
    let last_first = (month_first - ChronoDuration::days(1)).with_day(1).unwrap();
    let last_start = day_bounds(last_first).0;
    let sum_range = |a: i64, b: i64| -> i64 {
        sessions_in_range(&conn, &snap, a, b, &roots)
            .iter()
            .map(|s| s.end - s.start)
            .sum()
    };
    let elapsed = now_ts - month_start;
    let this_month_secs = sum_range(month_start, now_ts);
    let last_month_secs = sum_range(last_start, month_start);
    let last_month_to_date_secs = sum_range(last_start, (last_start + elapsed).min(month_start));

    // ── all-time records ──
    let mut stmt = conn
        .prepare("SELECT start_ts, end_ts, is_focus FROM sessions ORDER BY start_ts")
        .map_err(err)?;
    let mut lifetime_secs = 0i64;
    let mut all_dates: HashMap<NaiveDate, i64> = HashMap::new();
    let mut longest_focus_secs = 0i64;
    let mut longest_focus_date: Option<String> = None;
    let mut first_day: Option<String> = None;
    let mut focus_run: Option<(i64, i64)> = None;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)? != 0,
            ))
        })
        .map_err(err)?;
    for (start, end, is_focus) in rows.flatten() {
        lifetime_secs += end - start;
        if first_day.is_none() {
            first_day = chrono::DateTime::from_timestamp(start, 0)
                .map(|d| d.with_timezone(&Local).date_naive().to_string());
        }
        split_local_hours(start, end, |date, _, secs| {
            *all_dates.entry(date).or_insert(0) += secs;
        });
        if is_focus {
            // Same 90s merge rule the day view uses, so records agree with it.
            focus_run = match focus_run {
                Some((rs, re)) if start - re < 90 => Some((rs, end.max(re))),
                _ => Some((start, end)),
            };
            if let Some((rs, re)) = focus_run {
                if re - rs > longest_focus_secs {
                    longest_focus_secs = re - rs;
                    longest_focus_date = chrono::DateTime::from_timestamp(rs, 0)
                        .map(|d| d.with_timezone(&Local).date_naive().to_string());
                }
            }
        }
    }
    // Today's live/unwritten focus stretch can beat anything on record.
    let today_data = day_data(&conn, &snap, today, &roots);
    if today_data.longest_focus_stretch > longest_focus_secs {
        longest_focus_secs = today_data.longest_focus_stretch;
        longest_focus_date = Some(today.to_string());
    }
    // The in-progress session is never in the table; the window pass already
    // counted it, so let those dates win.
    for (date, secs) in &per_date {
        let e = all_dates.entry(*date).or_insert(0);
        *e = (*e).max(*secs);
    }
    if snap.state == "active" {
        if let Some(s_start) = snap.session_start {
            lifetime_secs += (now_ts - s_start).max(0);
        }
    }
    let busiest_day = all_dates
        .iter()
        .max_by_key(|(_, secs)| **secs)
        .map(|(d, secs)| (d.to_string(), *secs));

    Ok(Insights {
        window_days,
        window_secs,
        prev_window_secs,
        this_month: month_first.format("%Y-%m").to_string(),
        this_month_secs,
        last_month: last_first.format("%Y-%m").to_string(),
        last_month_secs,
        last_month_to_date_secs,
        longest_focus_secs,
        longest_focus_date,
        hour_secs,
        weekday_secs,
        weekday_days,
        late_night_secs,
        top_apps,
        busiest_day,
        first_day,
        days_tracked: all_dates.values().filter(|s| **s > 0).count() as i64,
        lifetime_secs,
    })
}

#[tauri::command]
pub fn list_apps(state: State<Shared>) -> Result<Vec<AppOut>> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT id, display_name, icon, category_id, process_name, merged_into, hidden
             FROM apps ORDER BY display_name",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            let process_name: String = r.get(4)?;
            Ok(AppOut {
                id: r.get(0)?,
                name: r.get(1)?,
                icon: r.get(2)?,
                category_id: r.get(3)?,
                is_background: db::is_background_process(&process_name),
                process_name,
                merged_into: r.get(5)?,
                hidden: r.get::<_, i64>(6)? != 0,
            })
        })
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

/// Tracked seconds per presented app across a span of days — what Today's
/// app_totals gives for one day, for a week or any other range.
#[tauri::command]
pub fn get_range_app_totals(
    state: State<Shared>,
    start_date: String,
    num_days: i64,
) -> Result<Vec<(i64, i64)>> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let roots = app_roots(&conn);
    let start = parse_date(&start_date)?;
    let (from, _) = day_bounds(start);
    let (to, _) = day_bounds(start + ChronoDuration::days(num_days.clamp(1, 62)));

    let hidden = hidden_app_ids(&conn, &roots);
    let mut totals: HashMap<i64, i64> = HashMap::new();
    for s in sessions_in_range(&conn, &snap, from, to, &roots) {
        if hidden.contains(&s.app_id) {
            continue;
        }
        *totals.entry(s.app_id).or_insert(0) += s.end - s.start;
    }
    let mut out: Vec<(i64, i64)> = totals.into_iter().collect();
    out.sort_by(|a, b| b.1.cmp(&a.1));
    Ok(out)
}

/// All-time tracked seconds per presented app, for the Apps page. Merged rows
/// are folded into their parent, so this is the same arithmetic the rest of the
/// UI does.
#[tauri::command]
pub fn list_app_totals(state: State<Shared>) -> Result<Vec<(i64, i64)>> {
    let conn = state.db.lock().unwrap();
    let snap = state.snapshot.lock().unwrap().clone();
    let roots = app_roots(&conn);

    let hidden = hidden_app_ids(&conn, &roots);
    let mut totals: HashMap<i64, i64> = HashMap::new();
    let mut stmt = conn
        .prepare("SELECT app_id, SUM(end_ts - start_ts) FROM sessions GROUP BY app_id")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?;
    for (app_id, secs) in rows.flatten() {
        if hidden.contains(&app_id) {
            continue;
        }
        *totals.entry(root_of(&roots, app_id)).or_insert(0) += secs;
    }
    // The in-progress session isn't written until it ends.
    if snap.state == "active" {
        if let (Some(app_id), Some(s_start)) = (snap.app_id, snap.session_start) {
            if !hidden.contains(&app_id) {
                let live = (Local::now().timestamp() - s_start).max(0);
                *totals.entry(root_of(&roots, app_id)).or_insert(0) += live;
            }
        }
    }

    let mut out: Vec<(i64, i64)> = totals.into_iter().collect();
    out.sort_by(|a, b| b.1.cmp(&a.1));
    Ok(out)
}

/// Hide or unhide an app. Presentation only — nothing is deleted and every
/// total keeps counting its time.
#[tauri::command]
pub fn set_app_hidden(state: State<Shared>, app_id: i64, hidden: bool) -> Result<()> {
    let conn = state.db.lock().unwrap();
    conn.execute(
        "UPDATE apps SET hidden = ?1 WHERE id = ?2",
        params![hidden as i64, app_id],
    )
    .map_err(err)?;
    Ok(())
}

/// Recomputes the tracker snapshot's running day total after rows are removed,
/// so the header doesn't show a stale figure until the next 2s poll.
fn resync_today_total(state: &State<Shared>) {
    let conn = state.db.lock().unwrap();
    let (start, _) = day_bounds(Local::now().date_naive());
    let stored: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(MIN(end_ts, ?1 + 86400) - MAX(start_ts, ?1)), 0)
             FROM sessions WHERE end_ts > ?1 AND start_ts < ?1 + 86400",
            [start],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mut snap = state.snapshot.lock().unwrap();
    let live = if snap.state == "active" {
        snap.session_start
            .map(|s| (Local::now().timestamp() - s).max(0))
            .unwrap_or(0)
    } else {
        0
    };
    snap.today_total_secs = stored + live;
}

/// Permanently deletes the given session rows. This is real data loss: the
/// time disappears from every total, unlike hiding an app.
#[tauri::command]
pub fn delete_sessions(state: State<Shared>, session_ids: Vec<i64>) -> Result<i64> {
    if session_ids.is_empty() {
        return Ok(0);
    }
    let deleted = {
        let conn = state.db.lock().unwrap();
        let sql = format!(
            "DELETE FROM sessions WHERE id IN ({})",
            placeholders(session_ids.len())
        );
        let vals: Vec<SqlValue> = session_ids.iter().map(|i| (*i).into()).collect();
        conn.execute(&sql, params_from_iter(vals)).map_err(err)? as i64
    };
    resync_today_total(&state);
    Ok(deleted)
}

/// Permanently deletes every recorded session for an app, including anything
/// merged into it. The app row itself stays so its category and merge
/// settings survive if it is ever seen again.
#[tauri::command]
pub fn clear_app_history(state: State<Shared>, app_id: i64) -> Result<i64> {
    let deleted = {
        let conn = state.db.lock().unwrap();
        let roots = app_roots(&conn);
        let family = app_family(&roots, app_id);
        let sql = format!(
            "DELETE FROM sessions WHERE app_id IN ({})",
            placeholders(family.len())
        );
        let vals: Vec<SqlValue> = family.iter().map(|i| (*i).into()).collect();
        conn.execute(&sql, params_from_iter(vals)).map_err(err)? as i64
    };
    resync_today_total(&state);
    Ok(deleted)
}

/// Attach `app_id` to `parent_id` (or detach with parent_id = None). Everything
/// the child ever tracked is presented under the parent from here on.
#[tauri::command]
pub fn set_app_merge(state: State<Shared>, app_id: i64, parent_id: Option<i64>) -> Result<()> {
    let conn = state.db.lock().unwrap();
    if let Some(parent) = parent_id {
        if parent == app_id {
            return Err("An app can't be merged into itself".into());
        }
        // Walk the target's chain: merging into your own descendant would
        // orphan both rows from any root.
        let roots = app_roots(&conn);
        if root_of(&roots, parent) == app_id {
            return Err("That would merge an app into one of its own children".into());
        }
        conn.execute(
            "UPDATE apps SET merged_into = ?1 WHERE id = ?2",
            params![parent, app_id],
        )
        .map_err(err)?;
        // Anything merged into the child follows it to the new parent, so a
        // chain never gets longer than one hop.
        conn.execute(
            "UPDATE apps SET merged_into = ?1 WHERE merged_into = ?2",
            params![parent, app_id],
        )
        .map_err(err)?;
    } else {
        conn.execute(
            "UPDATE apps SET merged_into = NULL WHERE id = ?1",
            params![app_id],
        )
        .map_err(err)?;
    }
    Ok(())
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

    // Anything merged into this app counts as this app.
    let roots = app_roots(&conn);
    let family = app_family(&roots, app_id);
    let in_family = format!("app_id IN ({})", placeholders(family.len()));
    let family_vals: Vec<SqlValue> = family.iter().map(|id| (*id).into()).collect();

    let sum_range = |start: i64, end: i64| -> i64 {
        let mut args: Vec<SqlValue> = vec![start.into(), end.into()];
        args.extend(family_vals.iter().cloned());
        let mut s: i64 = conn
            .query_row(
                &format!(
                    "SELECT COALESCE(SUM(MIN(end_ts, ?2) - MAX(start_ts, ?1)), 0)
                     FROM sessions WHERE {in_family} AND end_ts > ?1 AND start_ts < ?2"
                ),
                params_from_iter(args),
                |r| r.get(0),
            )
            .unwrap_or(0);
        if snap.state == "active" && snap.app_id.is_some_and(|a| family.contains(&a)) {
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

    let today_sessions: Vec<(i64, i64)> = sessions_in_range(&conn, &snap, t_start, t_end, &roots)
        .into_iter()
        .filter(|s| s.app_id == app_id)
        .map(|s| (s.start, s.end))
        .collect();
    let longest_today = today_sessions.iter().map(|(s, e)| e - s).max().unwrap_or(0);
    let longest_ever: i64 = conn
        .query_row(
            &format!("SELECT COALESCE(MAX(end_ts - start_ts), 0) FROM sessions WHERE {in_family}"),
            params_from_iter(family_vals.clone()),
            |r| r.get(0),
        )
        .unwrap_or(0)
        .max(longest_today);

    let mut title_args: Vec<SqlValue> = vec![(t_end - 7 * 86400).into()];
    title_args.extend(family_vals.iter().cloned());
    let mut stmt = conn
        .prepare(&format!(
            "SELECT window_title, SUM(end_ts - start_ts) AS d FROM sessions
             WHERE start_ts > ?1 AND window_title != '' AND {in_family}
             GROUP BY window_title ORDER BY d DESC LIMIT 8"
        ))
        .map_err(err)?;
    let titles: Vec<(String, i64)> = stmt
        .query_map(params_from_iter(title_args), |r| {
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
    let roots = app_roots(&conn);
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
        let today_total = summarize_day(&conn, &snap, today, &roots).total_secs;
        if today_total <= target * 60 {
            let mut d = today - ChronoDuration::days(1);
            while d >= first_date {
                if summarize_day(&conn, &snap, d, &roots).total_secs <= target * 60 {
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
pub fn export_data(
    state: State<Shared>,
    format: String,
    path: String,
    include_hidden: bool,
) -> Result<String> {
    let conn = state.db.lock().unwrap();
    // Hidden apps are left out unless explicitly asked for — an export is the
    // one place their names would otherwise escape.
    let roots = app_roots(&conn);
    let hidden = if include_hidden {
        HashSet::new()
    } else {
        hidden_app_ids(&conn, &roots)
    };
    let skip = if hidden.is_empty() {
        String::new()
    } else {
        // ids come from our own table, so interpolating them is safe here
        let ids: Vec<String> = hidden.iter().map(|i| i.to_string()).collect();
        format!(" WHERE s.app_id NOT IN ({})", ids.join(","))
    };
    let mut stmt = conn
        .prepare(&format!(
            "SELECT s.start_ts, s.end_ts, s.is_focus, s.window_title,
                    a.display_name, a.process_name, a.exe_path, c.name
             FROM sessions s
             JOIN apps a ON a.id = s.app_id
             LEFT JOIN categories c ON c.id = a.category_id
             {skip}
             ORDER BY s.start_ts"
        ))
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

// ---------- platform permissions ----------

#[derive(Serialize)]
pub struct PermissionStatus {
    /// Empty on Windows, and on a macOS install the user has already approved.
    pub missing: Vec<crate::platform::PermissionGap>,
    /// True when tracking cannot see the foreground app at all.
    pub blocking: bool,
}

/// What the OS still needs the user to grant before tracking works properly.
#[tauri::command]
pub fn get_permission_status() -> PermissionStatus {
    let missing = crate::platform::missing_permissions();
    PermissionStatus {
        blocking: missing.contains(&crate::platform::PermissionGap::Accessibility),
        missing,
    }
}

#[tauri::command]
pub fn open_permission_settings(gap: String) -> Result<()> {
    let gap = match gap.as_str() {
        "accessibility" => crate::platform::PermissionGap::Accessibility,
        "screen_recording" => crate::platform::PermissionGap::ScreenRecording,
        other => return Err(format!("unknown permission: {other}")),
    };
    crate::platform::open_permission_settings(gap);
    Ok(())
}
