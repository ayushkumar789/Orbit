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

/// Find or create the app row for an exe, resolving display name + icon on first sight.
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
    conn.execute(
        "INSERT INTO apps (exe_path, process_name, display_name, icon, category_id)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![exe_path, process_name, info.display_name, info.icon, cat],
    )
    .expect("insert app");
    conn.last_insert_rowid()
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
