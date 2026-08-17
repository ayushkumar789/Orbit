use rusqlite::{params, Connection};
use std::path::Path;

pub const CAT_FOCUS: &str = "Focus";
pub const CAT_OTHER: &str = "System & Other";

/// (name, color, is_system) — system categories cannot be renamed or deleted.
const DEFAULT_CATEGORIES: &[(&str, &str, bool)] = &[
    ("Productivity", "#5EEAD4", false),
    ("Communication", "#7DD3FC", false),
    ("Browsing", "#F5B85B", false),
    ("Entertainment", "#F9A8D4", false),
    ("Gaming", "#FB7185", false),
    ("Social", "#86EFAC", false),
    (CAT_FOCUS, "#A78BFA", true),
    (CAT_OTHER, "#94A3B8", true),
];

/// process name (lowercase, no .exe) → default category name
const DEFAULT_APP_CATEGORIES: &[(&str, &str)] = &[
    ("code", "Productivity"),
    ("devenv", "Productivity"),
    ("idea64", "Productivity"),
    ("studio64", "Productivity"),
    ("pycharm64", "Productivity"),
    ("webstorm64", "Productivity"),
    ("rider64", "Productivity"),
    ("clion64", "Productivity"),
    ("sublime_text", "Productivity"),
    ("notepad++", "Productivity"),
    ("notepad", "Productivity"),
    ("windowsterminal", "Productivity"),
    ("wt", "Productivity"),
    ("powershell", "Productivity"),
    ("pwsh", "Productivity"),
    ("cmd", "Productivity"),
    ("excel", "Productivity"),
    ("winword", "Productivity"),
    ("powerpnt", "Productivity"),
    ("onenote", "Productivity"),
    ("obsidian", "Productivity"),
    ("figma", "Productivity"),
    ("photoshop", "Productivity"),
    ("illustrator", "Productivity"),
    ("blender", "Productivity"),
    ("unity", "Productivity"),
    ("gitkraken", "Productivity"),
    ("postman", "Productivity"),
    ("dbeaver", "Productivity"),
    ("outlook", "Communication"),
    ("olk", "Communication"),
    ("teams", "Communication"),
    ("ms-teams", "Communication"),
    ("slack", "Communication"),
    ("discord", "Communication"),
    ("zoom", "Communication"),
    ("telegram", "Communication"),
    ("whatsapp", "Communication"),
    ("signal", "Communication"),
    ("thunderbird", "Communication"),
    ("chrome", "Browsing"),
    ("msedge", "Browsing"),
    ("firefox", "Browsing"),
    ("brave", "Browsing"),
    ("opera", "Browsing"),
    ("vivaldi", "Browsing"),
    ("arc", "Browsing"),
    ("zen", "Browsing"),
    ("spotify", "Entertainment"),
    ("vlc", "Entertainment"),
    ("wmplayer", "Entertainment"),
    ("netflix", "Entertainment"),
    ("primevideo", "Entertainment"),
    ("obs64", "Entertainment"),
    ("steam", "Gaming"),
    ("steamwebhelper", "Gaming"),
    ("epicgameslauncher", "Gaming"),
    ("riotclientservices", "Gaming"),
    ("leagueclient", "Gaming"),
    ("valorant", "Gaming"),
    ("cs2", "Gaming"),
    ("dota2", "Gaming"),
    ("minecraft", "Gaming"),
    ("javaw", "Gaming"),
    ("robloxplayerbeta", "Gaming"),
    ("explorer", CAT_OTHER),
    ("taskmgr", CAT_OTHER),
    ("systemsettings", CAT_OTHER),
    ("applicationframehost", CAT_OTHER),
    ("orbit", CAT_OTHER),
];

/// Windows shell/host processes that can take the foreground but aren't
/// something the user set out to use. Their time is still tracked, counted and
/// exported in full — this list only drives the default category and the
/// "hide system & background processes" toggle, which affects app *listings*.
pub const BACKGROUND_PROCESSES: &[&str] = &[
    "applicationframehost",
    "audiodg",
    "backgroundtaskhost",
    "conhost",
    "crashpad_handler",
    "csrss",
    "ctfmon",
    "dllhost",
    "dwm",
    "fontdrvhost",
    "git-credential-manager",
    "lockapp",
    "lsass",
    "msedgewebview2",
    "msmpeng",
    "openconsole",
    "runtimebroker",
    "searchapp",
    "searchhost",
    "searchindexer",
    "searchui",
    "securityhealthsystray",
    "shellexperiencehost",
    "sihost",
    "smartscreen",
    "spoolsv",
    "sppsvc",
    "startmenuexperiencehost",
    "svchost",
    "systemsettingsbroker",
    "taskhostw",
    "textinputhost",
    "useroobebroker",
    "widgets",
    "widgetservice",
    "wininit",
    "winlogon",
    "wwahost",
];

/// Helper executables that belong to a bigger app. Keyed by process name, the
/// value is the parent's resolved display name — matched against whatever the
/// parent app row is called once it exists. Users can add their own pairings
/// with the merge tool in Settings; this is just a sensible head start.
/// Deliberately short: only helpers that belong to exactly one parent. Shared
/// runtimes like msedgewebview2 host many unrelated apps, so they stay their
/// own entry (marked background) rather than being misattributed to one app.
const HELPER_PARENTS: &[(&str, &str)] = &[
    ("steamwebhelper", "Steam"),
    ("plugin-container", "Firefox"),
    ("chrome_proxy", "Google Chrome"),
];

pub fn is_background_process(process_name: &str) -> bool {
    let key = process_name.trim_end_matches(".exe").to_lowercase();
    BACKGROUND_PROCESSES.contains(&key.as_str())
}

pub fn open(path: &Path) -> Connection {
    let conn = Connection::open(path).expect("failed to open orbit.db");
    conn.pragma_update(None, "journal_mode", "WAL").ok();
    conn.pragma_update(None, "foreign_keys", "ON").ok();
    migrate(&conn);
    conn
}

fn migrate(conn: &Connection) {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY,
            name TEXT UNIQUE NOT NULL,
            color TEXT NOT NULL,
            is_system INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS apps (
            id INTEGER PRIMARY KEY,
            exe_path TEXT UNIQUE NOT NULL,
            process_name TEXT NOT NULL,
            display_name TEXT NOT NULL,
            icon TEXT,
            category_id INTEGER REFERENCES categories(id)
        );
        CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY,
            app_id INTEGER NOT NULL REFERENCES apps(id),
            window_title TEXT NOT NULL DEFAULT '',
            start_ts INTEGER NOT NULL,
            end_ts INTEGER NOT NULL,
            is_focus INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_start ON sessions(start_ts);
        CREATE INDEX IF NOT EXISTS idx_sessions_app ON sessions(app_id);
        CREATE TABLE IF NOT EXISTS limits (
            id INTEGER PRIMARY KEY,
            kind TEXT NOT NULL CHECK (kind IN ('app','category')),
            target_id INTEGER NOT NULL,
            minutes INTEGER NOT NULL,
            last_notified TEXT,
            UNIQUE(kind, target_id)
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
    )
    .expect("migration failed");

    for (name, color, system) in DEFAULT_CATEGORIES {
        conn.execute(
            "INSERT OR IGNORE INTO categories (name, color, is_system) VALUES (?1, ?2, ?3)",
            params![name, color, *system as i64],
        )
        .ok();
    }

    // apps.exe_path used to be the whole identity, so one app installed in
    // several places (a dev build, a release build, the installed copy) became
    // several rows. merged_into points a row at the app it really belongs to;
    // every UI aggregation resolves through it. Sessions keep pointing at the
    // row that was actually running, so exports stay literally true.
    // Hiding is presentation-only: the app's sessions still count toward every
    // total, they just stop being named anywhere in the UI. Deleting sessions
    // is the separate, destructive operation.
    if !has_column(conn, "apps", "hidden") {
        conn.execute(
            "ALTER TABLE apps ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0",
            [],
        )
        .expect("add apps.hidden");
    }

    if !has_column(conn, "apps", "merged_into") {
        conn.execute(
            "ALTER TABLE apps ADD COLUMN merged_into INTEGER REFERENCES apps(id)",
            [],
        )
        .expect("add apps.merged_into");
    }

    run_once(conn, MIGRATION_APP_IDENTITY, |conn| {
        // Order matters: names decide which rows are duplicates, so re-resolve
        // them (picking up packaged-app names like WhatsApp.Root -> WhatsApp)
        // before grouping.
        let refreshed = refresh_app_identities(conn);
        let merged = dedupe_by_display_name(conn) + apply_builtin_helper_merges(conn);
        format!("refreshed {refreshed} app identit(ies), merged {merged} duplicate row(s)")
    });
}

/// Re-resolves display name and icon for apps recorded before packaged-app
/// support existed. Rows whose executable is gone keep their name — we have
/// nothing better to replace it with — but a stored generic icon is cleared
/// either way so the UI falls back to its own monogram.
fn refresh_app_identities(conn: &Connection) -> usize {
    let generic = crate::appinfo::generic_icon_base64();
    let mut stmt = match conn.prepare("SELECT id, exe_path, process_name, display_name, icon FROM apps")
    {
        Ok(s) => s,
        Err(_) => return 0,
    };
    let rows: Vec<(i64, String, String, String, Option<String>)> = stmt
        .query_map([], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .map(|it| it.flatten().collect())
        .unwrap_or_default();

    let mut changed = 0usize;
    for (id, exe_path, process_name, old_name, old_icon) in rows {
        let icon_is_generic = matches!((&old_icon, &generic), (Some(a), Some(b)) if a == b);
        if !std::path::Path::new(&exe_path).exists() {
            if icon_is_generic
                && conn
                    .execute("UPDATE apps SET icon = NULL WHERE id = ?1", params![id])
                    .is_ok()
            {
                changed += 1;
            }
            continue;
        }
        let info = crate::appinfo::resolve(&exe_path, &process_name);
        if info.display_name == old_name && info.icon == old_icon {
            continue;
        }
        if conn
            .execute(
                "UPDATE apps SET display_name = ?1, icon = ?2 WHERE id = ?3",
                params![info.display_name, info.icon, id],
            )
            .is_ok()
        {
            changed += 1;
        }
    }
    changed
}

/// Bumped from v1: that pass named apps after the first <Application> in a
/// package manifest, which mislabels Windows' 39-app shell package. Re-running
/// is safe — the refresh re-resolves from disk and the merge step only ever
/// considers rows that aren't already merged.
const MIGRATION_APP_IDENTITY: &str = "migration_app_identity_v2";

fn has_column(conn: &Connection, table: &str, column: &str) -> bool {
    let mut stmt = match conn.prepare(&format!("PRAGMA table_info({table})")) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let found = stmt
        .query_map([], |r| r.get::<_, String>(1))
        .map(|rows| rows.flatten().any(|c| c == column))
        .unwrap_or(false);
    found
}

/// Runs `body` once ever, recording what it did in `settings` so the result is
/// inspectable later (and so it never runs twice).
fn run_once<F: FnOnce(&Connection) -> String>(conn: &Connection, key: &str, body: F) {
    if get_setting(conn, key).is_some() {
        return;
    }
    let summary = body(conn);
    let stamp = format!("{} — {}", chrono::Local::now().format("%Y-%m-%d %H:%M"), summary);
    set_setting(conn, key, &stamp);
    println!("[orbit] migration {key}: {summary}");
}

/// Points every app row sharing a display name at one root. The root is the
/// row with the most tracked time, so the surviving icon and category are the
/// ones that represent the app best.
fn dedupe_by_display_name(conn: &Connection) -> usize {
    let mut stmt = match conn.prepare(
        "SELECT a.display_name, a.id,
                COALESCE((SELECT SUM(s.end_ts - s.start_ts) FROM sessions s WHERE s.app_id = a.id), 0)
         FROM apps a WHERE a.merged_into IS NULL
         ORDER BY a.display_name",
    ) {
        Ok(s) => s,
        Err(_) => return 0,
    };
    let rows: Vec<(String, i64, i64)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .map(|it| it.flatten().collect())
        .unwrap_or_default();

    let mut groups: std::collections::HashMap<String, Vec<(i64, i64)>> = Default::default();
    for (name, id, secs) in rows {
        groups.entry(name).or_default().push((id, secs));
    }

    let mut merged = 0usize;
    for (_name, mut members) in groups {
        if members.len() < 2 {
            continue;
        }
        members.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let root = members[0].0;
        for (id, _) in &members[1..] {
            if conn
                .execute(
                    "UPDATE apps SET merged_into = ?1 WHERE id = ?2",
                    params![root, id],
                )
                .is_ok()
            {
                merged += 1;
            }
        }
    }
    merged
}

/// Attaches known helper executables to their parent app, when that parent has
/// actually been seen. Re-checked on every new app so a helper tracked before
/// its parent gets picked up later.
fn apply_builtin_helper_merges(conn: &Connection) -> usize {
    let mut merged = 0usize;
    for (helper, parent_name) in HELPER_PARENTS {
        let Ok(parent) = root_id_for_display_name(conn, parent_name) else {
            continue;
        };
        let mut stmt = match conn.prepare(
            "SELECT id FROM apps WHERE LOWER(process_name) = ?1 AND merged_into IS NULL AND id != ?2",
        ) {
            Ok(s) => s,
            Err(_) => continue,
        };
        let ids: Vec<i64> = stmt
            .query_map(params![helper, parent], |r| r.get(0))
            .map(|it| it.flatten().collect())
            .unwrap_or_default();
        for id in ids {
            if conn
                .execute(
                    "UPDATE apps SET merged_into = ?1 WHERE id = ?2",
                    params![parent, id],
                )
                .is_ok()
            {
                merged += 1;
            }
        }
    }
    merged
}

fn root_id_for_display_name(conn: &Connection, name: &str) -> rusqlite::Result<i64> {
    conn.query_row(
        "SELECT id FROM apps WHERE display_name = ?1 AND merged_into IS NULL LIMIT 1",
        params![name],
        |r| r.get(0),
    )
}

pub fn default_category_for(conn: &Connection, process_name: &str) -> i64 {
    let key = process_name.to_lowercase();
    let cat_name = DEFAULT_APP_CATEGORIES
        .iter()
        .find(|(p, _)| *p == key)
        .map(|(_, c)| *c)
        .unwrap_or(CAT_OTHER);
    conn.query_row(
        "SELECT id FROM categories WHERE name = ?1",
        params![cat_name],
        |r| r.get(0),
    )
    .unwrap_or(1)
}

pub fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |r| r.get(0),
    )
    .ok()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .ok();
}

/// Find or create the app row for an exe, resolving display name + icon on first
/// sight. Lookup stays keyed on exe_path so the tracker's hot path is one
/// indexed query; identity is reconciled only when a genuinely new path shows
/// up, by pointing it at any existing row with the same display name.
pub fn upsert_app(conn: &Connection, exe_path: &str, process_name: &str) -> i64 {
    if let Ok(id) = conn.query_row(
        "SELECT id FROM apps WHERE exe_path = ?1",
        params![exe_path],
        |r| r.get::<_, i64>(0),
    ) {
        return id;
    }
    let info = crate::appinfo::resolve(exe_path, process_name);
    let cat = default_category_for(conn, process_name);

    // Another install/build of something already tracked, or a known helper?
    // Either way this row becomes a child of the app it belongs to.
    let key = process_name.trim_end_matches(".exe").to_lowercase();
    let parent = HELPER_PARENTS
        .iter()
        .find(|(h, _)| *h == key)
        .and_then(|(_, p)| root_id_for_display_name(conn, p).ok())
        .or_else(|| root_id_for_display_name(conn, &info.display_name).ok());

    conn.execute(
        "INSERT INTO apps (exe_path, process_name, display_name, icon, category_id, merged_into)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            exe_path,
            process_name,
            info.display_name,
            info.icon,
            cat,
            parent
        ],
    )
    .expect("insert app");
    let id = conn.last_insert_rowid();

    // This new row may itself be the parent a previously-seen helper was
    // waiting for (helper tracked before its app was ever launched).
    apply_builtin_helper_merges(conn);
    id
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds the schema the way a real database has it, then seeds rows.
    fn seeded() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let other: i64 = conn
            .query_row(
                "SELECT id FROM categories WHERE name = ?1",
                params![CAT_OTHER],
                |r| r.get(0),
            )
            .unwrap();
        let add = |conn: &Connection, path: &str, proc: &str, name: &str| -> i64 {
            conn.execute(
                "INSERT INTO apps (exe_path, process_name, display_name, category_id)
                 VALUES (?1, ?2, ?3, ?4)",
                params![path, proc, name, other],
            )
            .unwrap();
            conn.last_insert_rowid()
        };
        let a = add(&conn, r"C:\a\orbit.exe", "orbit", "Orbit");
        let b = add(&conn, r"C:\b\orbit.exe", "orbit", "Orbit");
        let c = add(&conn, r"C:\c\steam.exe", "steam", "Steam");
        let d = add(&conn, r"C:\c\steamwebhelper.exe", "steamwebhelper", "Steam Client WebHelper");
        // b has the most time, so it should win the root spot.
        for (app, dur) in [(a, 100), (b, 900), (c, 10), (d, 50)] {
            conn.execute(
                "INSERT INTO sessions (app_id, window_title, start_ts, end_ts)
                 VALUES (?1, '', 0, ?2)",
                params![app, dur],
            )
            .unwrap();
        }
        conn
    }

    fn merged_into(conn: &Connection, id: i64) -> Option<i64> {
        conn.query_row("SELECT merged_into FROM apps WHERE id = ?1", [id], |r| {
            r.get(0)
        })
        .unwrap()
    }

    #[test]
    fn duplicate_display_names_collapse_onto_the_busiest_row() {
        let conn = seeded();
        assert_eq!(dedupe_by_display_name(&conn), 1);
        // id 2 has 900s vs id 1's 100s, so 1 folds into 2.
        assert_eq!(merged_into(&conn, 1), Some(2));
        assert_eq!(merged_into(&conn, 2), None);
    }

    #[test]
    fn known_helpers_attach_to_their_parent() {
        let conn = seeded();
        assert_eq!(apply_builtin_helper_merges(&conn), 1);
        assert_eq!(merged_into(&conn, 4), Some(3)); // webhelper -> Steam
        assert_eq!(merged_into(&conn, 3), None);
    }

    #[test]
    fn dedupe_is_idempotent_and_leaves_sessions_alone() {
        let conn = seeded();
        let before: i64 = conn
            .query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0))
            .unwrap();
        dedupe_by_display_name(&conn);
        assert_eq!(dedupe_by_display_name(&conn), 0, "second run is a no-op");
        let after: i64 = conn
            .query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(before, after, "migration must not touch session rows");
    }

    #[test]
    fn run_once_records_and_does_not_repeat() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let mut runs = 0;
        for _ in 0..3 {
            run_once(&conn, "probe_key", |_| {
                runs += 1;
                "did a thing".into()
            });
        }
        assert_eq!(runs, 1, "body runs on the first call only");
        assert!(get_setting(&conn, "probe_key").unwrap().contains("did a thing"));
        // migrate() itself already stamped the real migration.
        assert!(get_setting(&conn, MIGRATION_APP_IDENTITY).is_some());
    }
}

pub fn insert_session(
    conn: &Connection,
    app_id: i64,
    title: &str,
    start_ts: i64,
    end_ts: i64,
    is_focus: bool,
) {
    conn.execute(
        "INSERT INTO sessions (app_id, window_title, start_ts, end_ts, is_focus)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![app_id, title, start_ts, end_ts, is_focus as i64],
    )
    .ok();
}
