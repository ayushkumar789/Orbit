//! macOS: display name and icon straight out of the `.app` bundle.
//!
//! The Windows path reads PE version info; macOS has no equivalent, so the
//! bundle's Info.plist is the source of truth. Deliberately pure Rust rather
//! than NSImage/NSBitmapImageRep bridging — reading a plist and decoding an
//! .icns needs no Objective-C, no main thread, and no AppKit at all.

use crate::appinfo::AppInfo;
use base64::Engine;
use std::path::{Path, PathBuf};

/// Walks up to the `.app` that contains `path` (or `path` itself if it is one).
fn bundle_root(path: &str) -> Option<PathBuf> {
    let p = Path::new(path);
    if p.extension().is_some_and(|e| e == "app") {
        return Some(p.to_path_buf());
    }
    let mut cur = p;
    // /Applications/Foo.app/Contents/MacOS/Foo is four levels down.
    for _ in 0..5 {
        cur = cur.parent()?;
        if cur.extension().is_some_and(|e| e == "app") {
            return Some(cur.to_path_buf());
        }
    }
    None
}

pub fn resolve(exe_path: &str, process_name: &str) -> AppInfo {
    let bundle = bundle_root(exe_path);
    let plist = bundle
        .as_ref()
        .and_then(|b| plist::Value::from_file(b.join("Contents/Info.plist")).ok());

    let get = |key: &str| -> Option<String> {
        plist
            .as_ref()?
            .as_dictionary()?
            .get(key)?
            .as_string()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };

    // CFBundleDisplayName is what Finder shows; CFBundleName is the short form.
    let display_name = get("CFBundleDisplayName")
        .or_else(|| get("CFBundleName"))
        .or_else(|| {
            bundle
                .as_ref()
                .and_then(|b| b.file_stem())
                .map(|s| s.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| process_name.to_string());

    let icon = bundle
        .as_ref()
        .and_then(|b| icon_png(b, get("CFBundleIconFile").as_deref()))
        .map(|png| base64::engine::general_purpose::STANDARD.encode(png));

    AppInfo { display_name, icon }
}

/// Decodes the bundle's .icns and re-encodes one sensible size as PNG, matching
/// what the Windows path produces so the frontend needs no per-platform code.
fn icon_png(bundle: &Path, declared: Option<&str>) -> Option<Vec<u8>> {
    let resources = bundle.join("Contents/Resources");

    // Info.plist may name the icon with or without the extension, and some
    // bundles omit the key entirely — fall back to the conventional name.
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(name) = declared {
        candidates.push(resources.join(name));
        if !name.ends_with(".icns") {
            candidates.push(resources.join(format!("{name}.icns")));
        }
    }
    candidates.push(resources.join("AppIcon.icns"));

    let file = candidates.into_iter().find(|p| p.is_file())?;
    let family = icns::IconFamily::read(std::io::BufReader::new(std::fs::File::open(file).ok()?))
        .ok()?;

    // Prefer something close to the 48px the UI draws; fall back to whatever
    // the bundle actually ships.
    let preferred = [
        icns::IconType::RGBA32_64x64,
        icns::IconType::RGBA32_128x128,
        icns::IconType::RGBA32_32x32,
        icns::IconType::RGBA32_256x256,
        icns::IconType::RGBA32_512x512,
    ];
    let image = preferred
        .iter()
        .find_map(|t| family.get_icon_with_type(*t).ok())
        .or_else(|| {
            family
                .available_icons()
                .into_iter()
                .find_map(|t| family.get_icon_with_type(t).ok())
        })?;

    let mut png = Vec::new();
    image.write_png(&mut png).ok()?;
    Some(png)
}
