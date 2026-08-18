mod appinfo;
#[cfg(target_os = "macos")]
mod appinfo_macos;
mod commands;
mod db;
mod platform;
mod tracker;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Listener, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tracker::Shared;

/// Hiding the Win32 window does not stop WebView2 compositing: the controller
/// keeps presenting its swap chain at vsync, which measured ~11% of this
/// machine's GPU with the app sitting in the tray doing nothing (page idle,
/// renderer CPU at ~0). Clearing `IsVisible` on the controller is what
/// actually parks the compositor. Restoring sets it back before showing.
#[cfg(windows)]
fn set_webview_visible(win: &tauri::WebviewWindow, visible: bool) {
    win.with_webview(move |wv| unsafe {
        wv.controller().SetIsVisible(visible.into()).ok();
    })
    .ok();
}

#[cfg(not(windows))]
fn set_webview_visible(_win: &tauri::WebviewWindow, _visible: bool) {}

fn show_main(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        set_webview_visible(&win, true);
        win.show().ok();
        win.unminimize().ok();
        win.set_focus().ok();
        // WebView2 fires no visibility events for programmatic hide/show, so
        // the frontend is told explicitly — it pauses the 3D centerpiece and
        // ambient animations while hidden (see the listener in App.tsx).
        win.emit("orbit://hidden", false).ok();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None::<Vec<&str>>,
        ))
        .setup(|app| {
            // The main window is built here rather than in tauri.conf.json so
            // the browser args can differ per profile. Dev keeps the page
            // alive in the background (WebView2 otherwise suspends it, kills
            // the Vite HMR socket, and full-reloads on refocus); release MUST
            // NOT ship those flags — a hidden tray app has to throttle and
            // suspend normally or the 3D centerpiece would render 24/7.
            #[allow(unused_mut)]
            let mut win = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::default(),
            )
            .title("Orbit")
            .inner_size(1280.0, 820.0)
            .min_inner_size(980.0, 660.0)
            // Windows draws its own traffic lights in the custom titlebar;
            // macOS already provides real ones, so use the native chrome there
            // rather than shipping a second, fake set.
            .decorations(cfg!(target_os = "macos"))
            .center();
            #[cfg(debug_assertions)]
            {
                win = win.additional_browser_args(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
                     --disable-background-timer-throttling \
                     --disable-backgrounding-occluded-windows \
                     --disable-renderer-backgrounding",
                );
            }
            win.build()?;

            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("orbit.db"));

            let idle = db::get_setting(&conn, "idle_threshold_secs")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(60);

            app.manage(Shared {
                db: Mutex::new(conn),
                paused: AtomicBool::new(false),
                idle_threshold_secs: AtomicU64::new(idle),
                focus_started: Mutex::new(None),
                snapshot: Mutex::new(Default::default()),
            });

            // Tray
            let open_i = MenuItem::with_id(app, "open", "Open Orbit", true, None::<&str>)?;
            let pause_i =
                CheckMenuItem::with_id(app, "pause", "Pause tracking", true, false, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Orbit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_i, &pause_i, &quit_i])?;

            let pause_for_menu = pause_i.clone();
            let tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Orbit — tracking your day")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    "pause" => {
                        let paused = pause_for_menu.is_checked().unwrap_or(false);
                        app.state::<Shared>().paused.store(paused, Ordering::Relaxed);
                        app.emit("orbit://paused", paused).ok();
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Keep the tray check state + tooltip in sync when the UI toggles pause.
            app.listen("orbit://paused", move |event| {
                if let Ok(paused) = serde_json::from_str::<bool>(event.payload()) {
                    pause_i.set_checked(paused).ok();
                    tray.set_tooltip(Some(if paused {
                        "Orbit — tracking paused"
                    } else {
                        "Orbit — tracking your day"
                    }))
                    .ok();
                }
            });

            tracker::spawn(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window hides to tray; tracking keeps running. The
            // explicit hidden event is what stops the frontend's rendering —
            // WebView2 reports neither blur nor visibilitychange for a hidden
            // window, and an unthrottled rAF loop would burn CPU/GPU 24/7.
            if let WindowEvent::CloseRequested { api, .. } = event {
                window.hide().ok();
                api.prevent_close();
                window.emit("orbit://hidden", true).ok();
                if let Some(win) = window.get_webview_window("main") {
                    set_webview_visible(&win, false);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::get_today,
            commands::get_day,
            commands::get_days,
            commands::get_timeline,
            commands::get_insights,
            commands::list_apps,
            commands::list_app_totals,
            commands::get_range_app_totals,
            commands::set_app_merge,
            commands::set_app_hidden,
            commands::get_permission_status,
            commands::open_permission_settings,
            commands::delete_sessions,
            commands::clear_app_history,
            commands::set_app_category,
            commands::list_categories,
            commands::create_category,
            commands::update_category,
            commands::delete_category,
            commands::get_app_detail,
            commands::list_limits,
            commands::set_limit,
            commands::delete_limit,
            commands::get_settings,
            commands::set_setting,
            commands::set_paused,
            commands::start_focus,
            commands::stop_focus,
            commands::get_streaks,
            commands::export_data,
            commands::clear_all_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Orbit");
}
