//! macOS: frontmost app via NSWorkspace, window title via the window server,
//! idle via the event source.
//!
//! Two separate permissions are in play and they fail differently, which is why
//! `missing_permissions` distinguishes them:
//!
//!   Accessibility    — without it we get no useful foreground app at all.
//!   Screen Recording — apps still resolve, but every window *title* comes back
//!                      empty. Tracking is still useful without it, just less
//!                      detailed, so it is treated as optional.

use super::{Foreground, PermissionGap};
use objc2::rc::Retained;
use objc2_app_kit::{NSRunningApplication, NSWorkspace};
use std::ffi::c_void;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
    fn CGEventSourceSecondsSinceLastEventType(state: u32, event_type: u32) -> f64;
}

/// kCGAnyInputEventType — any keyboard, mouse or tablet input resets idle.
const ANY_INPUT_EVENT: u32 = 0xFFFF_FFFF;
/// kCGEventSourceStateCombinedSessionState
const COMBINED_SESSION_STATE: u32 = 0;

pub fn idle_seconds() -> u64 {
    let secs =
        unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION_STATE, ANY_INPUT_EVENT) };
    if secs.is_finite() && secs > 0.0 {
        secs as u64
    } else {
        0
    }
}

pub fn missing_permissions() -> Vec<PermissionGap> {
    let mut gaps = Vec::new();
    if !unsafe { AXIsProcessTrusted() } {
        gaps.push(PermissionGap::Accessibility);
    }
    if !unsafe { CGPreflightScreenCaptureAccess() } {
        gaps.push(PermissionGap::ScreenRecording);
    }
    gaps
}

/// Sends the user straight to the right settings pane instead of making them
/// hunt for it. Screen Recording also gets the system prompt, which macOS only
/// shows the first time it is asked for.
pub fn open_permission_settings(gap: PermissionGap) {
    let anchor = match gap {
        PermissionGap::Accessibility => "Privacy_Accessibility",
        PermissionGap::ScreenRecording => {
            unsafe { CGRequestScreenCaptureAccess() };
            "Privacy_ScreenCapture"
        }
    };
    let _ = std::process::Command::new("open")
        .arg(format!(
            "x-apple.systempreferences:com.apple.preference.security?{anchor}"
        ))
        .spawn();
}

pub fn foreground_window() -> Option<Foreground> {
    let app: Retained<NSRunningApplication> =
        unsafe { NSWorkspace::sharedWorkspace().frontmostApplication() }?;

    let pid = unsafe { app.processIdentifier() };

    // The bundle URL is the app's real identity on macOS (/Applications/Foo.app)
    // and is what appinfo reads Info.plist and the icon out of. Agents and
    // helpers that have no bundle fall back to their executable path.
    let exe_path = unsafe { app.bundleURL() }
        .and_then(|url| unsafe { url.path() })
        .map(|p| p.to_string())
        .or_else(|| {
            unsafe { app.executableURL() }
                .and_then(|url| unsafe { url.path() })
                .map(|p| p.to_string())
        })?;

    let process_name = unsafe { app.localizedName() }
        .map(|n| n.to_string())
        .or_else(|| {
            std::path::Path::new(&exe_path)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| "Unknown".into());

    Some(Foreground {
        title: window_title_for_pid(pid).unwrap_or_default(),
        exe_path,
        process_name,
    })
}

// ---- window title -------------------------------------------------------
//
// NSRunningApplication has no notion of windows, so the title has to come from
// the window server. Without Screen Recording macOS still returns the window
// list but strips every name, which is why an empty title here is a normal,
// non-fatal outcome rather than an error.

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: *const c_void);
    fn CFArrayGetCount(array: *const c_void) -> isize;
    fn CFArrayGetValueAtIndex(array: *const c_void, idx: isize) -> *const c_void;
    fn CFDictionaryGetValue(dict: *const c_void, key: *const c_void) -> *const c_void;
    fn CFStringCreateWithCString(
        alloc: *const c_void,
        cstr: *const i8,
        encoding: u32,
    ) -> *const c_void;
    fn CFStringGetCString(s: *const c_void, buf: *mut i8, len: isize, encoding: u32) -> bool;
    fn CFStringGetLength(s: *const c_void) -> isize;
    fn CFNumberGetValue(number: *const c_void, the_type: i32, value: *mut c_void) -> bool;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *const c_void;
}

const CG_WINDOW_LIST_ON_SCREEN_ONLY: u32 = 1 << 0;
const CG_WINDOW_LIST_EXCLUDE_DESKTOP: u32 = 1 << 4;
const CG_NULL_WINDOW_ID: u32 = 0;
const CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
const CF_NUMBER_SINT32_TYPE: i32 = 3;

/// Owned CFString, released on drop.
struct CFStr(*const c_void);

impl CFStr {
    fn new(s: &str) -> Option<Self> {
        let c = std::ffi::CString::new(s).ok()?;
        let raw = unsafe {
            CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), CF_STRING_ENCODING_UTF8)
        };
        (!raw.is_null()).then_some(CFStr(raw))
    }
}

impl Drop for CFStr {
    fn drop(&mut self) {
        unsafe { CFRelease(self.0) }
    }
}

fn cf_string_to_rust(s: *const c_void) -> Option<String> {
    if s.is_null() {
        return None;
    }
    // Length is in UTF-16 units; 4 bytes per unit is the UTF-8 worst case.
    let cap = unsafe { CFStringGetLength(s) } * 4 + 1;
    let mut buf = vec![0i8; cap as usize];
    if !unsafe { CFStringGetCString(s, buf.as_mut_ptr(), cap, CF_STRING_ENCODING_UTF8) } {
        return None;
    }
    let bytes: Vec<u8> = buf
        .iter()
        .take_while(|c| **c != 0)
        .map(|c| *c as u8)
        .collect();
    String::from_utf8(bytes).ok()
}

fn cf_number_i32(value: *const c_void) -> Option<i32> {
    if value.is_null() {
        return None;
    }
    let mut out: i32 = 0;
    let ok = unsafe {
        CFNumberGetValue(
            value,
            CF_NUMBER_SINT32_TYPE,
            &mut out as *mut i32 as *mut c_void,
        )
    };
    ok.then_some(out)
}

/// The frontmost on-screen window belonging to `pid`, if it has a name.
fn window_title_for_pid(pid: i32) -> Option<String> {
    let key_pid = CFStr::new("kCGWindowOwnerPID")?;
    let key_name = CFStr::new("kCGWindowName")?;
    let key_layer = CFStr::new("kCGWindowLayer")?;

    let list = unsafe {
        CGWindowListCopyWindowInfo(
            CG_WINDOW_LIST_ON_SCREEN_ONLY | CG_WINDOW_LIST_EXCLUDE_DESKTOP,
            CG_NULL_WINDOW_ID,
        )
    };
    if list.is_null() {
        return None;
    }

    let mut found = None;
    // The list comes back front-to-back, so the first match is the active window.
    for i in 0..unsafe { CFArrayGetCount(list) } {
        let win = unsafe { CFArrayGetValueAtIndex(list, i) };
        if win.is_null() {
            continue;
        }
        let owner = cf_number_i32(unsafe { CFDictionaryGetValue(win, key_pid.0) });
        if owner != Some(pid) {
            continue;
        }
        // Layer 0 is a normal window; menus, docks and panels sit above it.
        if cf_number_i32(unsafe { CFDictionaryGetValue(win, key_layer.0) }).unwrap_or(0) != 0 {
            continue;
        }
        if let Some(name) = cf_string_to_rust(unsafe { CFDictionaryGetValue(win, key_name.0) }) {
            if !name.is_empty() {
                found = Some(name);
                break;
            }
        }
    }
    unsafe { CFRelease(list) };
    found
}
