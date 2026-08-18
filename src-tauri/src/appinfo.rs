//! Resolves a running app into a human display name and a base64 PNG icon.
//!
//! How that is done is entirely platform-specific — PE version info and shell
//! icons on Windows, the .app bundle on macOS — so `resolve` dispatches and the
//! rest of the codebase never has to care.

#[cfg(target_os = "windows")]
use base64::Engine;
#[cfg(target_os = "windows")]
use windows::core::PCWSTR;
#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    DIB_RGB_COLORS,
};
#[cfg(target_os = "windows")]
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
#[cfg(target_os = "windows")]
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
#[cfg(target_os = "windows")]
use windows::Win32::UI::Shell::{
    SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_USEFILEATTRIBUTES,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

pub struct AppInfo {
    pub display_name: String,
    pub icon: Option<String>,
}

#[cfg(target_os = "macos")]
pub fn resolve(exe_path: &str, process_name: &str) -> AppInfo {
    crate::appinfo_macos::resolve(exe_path, process_name)
}

/// The generic-icon probe is a Windows shell concept; macOS bundles either have
/// an icon or they don't.
#[cfg(target_os = "macos")]
pub fn generic_icon_base64() -> Option<String> {
    None
}

#[cfg(target_os = "windows")]
pub fn resolve(exe_path: &str, process_name: &str) -> AppInfo {
    // Packaged (MSIX/Store) apps carry no version info and their exe usually
    // has no icon resource, so the shell hands back the generic one. Their
    // AppxManifest has both, and it sits next to the exe.
    let packaged = packaged_app_info(exe_path);

    let display_name = packaged
        .as_ref()
        .and_then(|p| p.display_name.clone())
        .or_else(|| file_description(exe_path))
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| clean_process_name(process_name));

    let icon = packaged
        .and_then(|p| p.icon_png)
        .or_else(|| extract_icon_png(exe_path))
        // A generic shell icon is worse than none: the UI's own monogram
        // fallback at least says which app it is.
        .filter(|png| !is_generic_shell_icon(png))
        .map(|png| base64::engine::general_purpose::STANDARD.encode(png));

    AppInfo { display_name, icon }
}

/// The icon the shell returns for an executable it can't read anything from.
/// Resolved once, then compared against so those blanks become `None`.
#[cfg(target_os = "windows")]
fn generic_exe_icon() -> &'static Option<Vec<u8>> {
    static GENERIC: std::sync::OnceLock<Option<Vec<u8>>> = std::sync::OnceLock::new();
    GENERIC.get_or_init(|| {
        // USEFILEATTRIBUTES means the path never has to exist — this asks the
        // shell purely "what does an .exe look like".
        unsafe {
            let path = wide(r"C:\__orbit_generic_probe__.exe");
            let mut shfi = SHFILEINFOW::default();
            SHGetFileInfoW(
                PCWSTR(path.as_ptr()),
                FILE_ATTRIBUTE_NORMAL,
                Some(&mut shfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON | SHGFI_USEFILEATTRIBUTES,
            );
            if shfi.hIcon.is_invalid() {
                return None;
            }
            let png = icon_to_png(shfi.hIcon);
            DestroyIcon(shfi.hIcon).ok();
            png
        }
    })
}

#[cfg(target_os = "windows")]
fn is_generic_shell_icon(png: &[u8]) -> bool {
    generic_exe_icon().as_deref().is_some_and(|g| g == png)
}

/// The generic icon as stored in the database, so existing rows that captured
/// it before this fallback existed can be recognised and cleared.
#[cfg(target_os = "windows")]
pub fn generic_icon_base64() -> Option<String> {
    generic_exe_icon()
        .as_deref()
        .map(|png| base64::engine::general_purpose::STANDARD.encode(png))
}

#[cfg(target_os = "windows")]
struct PackagedInfo {
    display_name: Option<String>,
    icon_png: Option<Vec<u8>>,
}

/// Reads AppxManifest.xml beside a packaged app's exe for its real name and
/// logo. Deliberately a hand-rolled tag scan rather than a full XML parser:
/// we need two well-known elements from a file we control the shape of, and
/// this keeps a dependency out of the tracker's first-sight path.
#[cfg(target_os = "windows")]
fn packaged_app_info(exe_path: &str) -> Option<PackagedInfo> {
    let root = package_root(exe_path)?;
    let manifest = std::fs::read_to_string(root.join("AppxManifest.xml")).ok()?;

    // A package can declare many apps — the Windows shell package ships 39 —
    // so find the <Application> whose Executable is actually ours rather than
    // taking the first one.
    let exe_file = std::path::Path::new(exe_path)
        .file_name()?
        .to_string_lossy()
        .to_lowercase();
    let blocks = application_blocks(&manifest);
    let matched = blocks.iter().find(|b| {
        tag_attr(b, "Application", "Executable").is_some_and(|e| {
            e.to_lowercase()
                .rsplit(['\\', '/'])
                .next()
                .is_some_and(|f| f == exe_file)
        })
    });
    // Package-level fields describe the package as a whole, so they're only
    // trustworthy when the package *is* one app.
    let single_app = blocks.len() <= 1;
    let source = matched.or_else(|| if single_app { blocks.first() } else { None });

    let literal = |s: String| {
        let s = s.trim().to_string();
        // ms-resource: values need the package's resource index to resolve;
        // the process-name fallback reads better than a raw resource URI.
        (!s.is_empty() && !s.starts_with("ms-resource:")).then_some(s)
    };

    let display_name = source
        .and_then(|b| {
            tag_attr(b, "uap:VisualElements", "DisplayName")
                .or_else(|| tag_attr(b, "VisualElements", "DisplayName"))
        })
        .and_then(literal)
        .or_else(|| {
            if single_app {
                tag_text(&manifest, "DisplayName").and_then(literal)
            } else {
                None
            }
        });

    // The logo is worth taking even when the name isn't resolvable — a real
    // icon beats the generic one regardless of what the app ends up called.
    let logo = source
        .and_then(|b| {
            tag_attr(b, "uap:VisualElements", "Square44x44Logo")
                .or_else(|| tag_attr(b, "VisualElements", "Square44x44Logo"))
                .or_else(|| tag_attr(b, "uap:VisualElements", "Square150x150Logo"))
                .or_else(|| tag_attr(b, "VisualElements", "Square150x150Logo"))
        })
        .or_else(|| if single_app { tag_text(&manifest, "Logo") } else { None });

    Some(PackagedInfo {
        display_name,
        icon_png: logo.and_then(|l| best_logo_asset(&root, &l)),
    })
}

/// The package directory for an exe under WindowsApps / SystemApps, i.e. the
/// first ancestor that actually holds an AppxManifest.xml.
#[cfg(target_os = "windows")]
fn package_root(exe_path: &str) -> Option<std::path::PathBuf> {
    let lower = exe_path.to_lowercase();
    if !lower.contains(r"\windowsapps\") && !lower.contains(r"\systemapps\") {
        return None;
    }
    let mut dir = std::path::Path::new(exe_path).parent()?;
    for _ in 0..4 {
        if dir.join("AppxManifest.xml").is_file() {
            return Some(dir.to_path_buf());
        }
        dir = dir.parent()?;
    }
    None
}

/// Picks the best PNG for a manifest logo reference. Assets ship as scale- and
/// targetsize- variants (`AppList.png` -> `AppList.targetsize-256.png`), so
/// take the largest non-light-theme variant — white-on-transparent "unplated
/// light" art would vanish against a dark UI.
#[cfg(target_os = "windows")]
fn best_logo_asset(root: &std::path::Path, logo: &str) -> Option<Vec<u8>> {
    let rel = logo.replace('/', "\\");
    let full = root.join(&rel);
    let dir = full.parent()?;
    let stem = full.file_stem()?.to_string_lossy().to_lowercase();

    let mut best: Option<(u64, std::path::PathBuf)> = None;
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        if path.extension().is_none_or(|e| !e.eq_ignore_ascii_case("png")) {
            continue;
        }
        let name = path.file_stem()?.to_string_lossy().to_lowercase();
        if name != stem && !name.starts_with(&format!("{stem}.")) {
            continue;
        }
        if name.contains("lightunplated") || name.contains("theme-light") {
            continue;
        }
        let size = entry.metadata().ok()?.len();
        // Anything past a few hundred KB is a tile, not an app icon.
        if size == 0 || size > 400_000 {
            continue;
        }
        if best.as_ref().is_none_or(|(b, _)| size > *b) {
            best = Some((size, path));
        }
    }
    let path = best.map(|(_, p)| p).or(Some(full)).filter(|p| p.is_file())?;
    std::fs::read(path).ok()
}

/// Each `<Application …>…</Application>` element in a manifest, as raw slices.
#[cfg(target_os = "windows")]
fn application_blocks(xml: &str) -> Vec<&str> {
    const OPEN: &str = "<Application";
    let mut out = Vec::new();
    let mut at = 0usize;
    while let Some(rel) = xml[at..].find(OPEN) {
        let start = at + rel;
        let after = start + OPEN.len();
        at = after;
        // Skip the <Applications> container that wraps them.
        if !xml[after..]
            .chars()
            .next()
            .is_some_and(|c| c.is_whitespace() || c == '>' || c == '/')
        {
            continue;
        }
        let Some(tag_end_rel) = xml[start..].find('>') else {
            break;
        };
        let tag_end = start + tag_end_rel;
        let end = if xml[start..tag_end].ends_with('/') {
            tag_end + 1
        } else {
            match xml[tag_end..].find("</Application>") {
                Some(close) => tag_end + close + "</Application>".len(),
                None => tag_end + 1,
            }
        };
        out.push(&xml[start..end]);
        at = end;
    }
    out
}

/// Value of `attr` on the first `<tag ...>` found.
#[cfg(target_os = "windows")]
fn tag_attr(xml: &str, tag: &str, attr: &str) -> Option<String> {
    let start = xml.find(&format!("<{tag}"))?;
    let rest = &xml[start..];
    let end = rest.find('>')?;
    let open = &rest[..end];
    let key = format!("{attr}=\"");
    let at = open.find(&key)? + key.len();
    let val = &open[at..];
    Some(val[..val.find('"')?].to_string())
}

/// Text content of the first `<tag>…</tag>`.
#[cfg(target_os = "windows")]
fn tag_text(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let start = xml.find(&open)? + open.len();
    let rest = &xml[start..];
    let end = rest.find(&format!("</{tag}>"))?;
    Some(rest[..end].trim().to_string())
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;

    const MULTI: &str = r#"<Package>
      <Properties><DisplayName>ms-resource:ProductPkgDisplayName</DisplayName></Properties>
      <Applications>
        <Application Id="PackageMetadata">
          <uap:VisualElements DisplayName="DesktopPackageMetadata" Square44x44Logo="Assets\meta.png" />
        </Application>
        <Application Id="CortanaUI" Executable="SearchHost.exe">
          <uap:VisualElements DisplayName="ms-resource:Cortana.UI/Resources/TileDisplayName"
                              Square44x44Logo="Assets\search.png" />
        </Application>
      </Applications>
    </Package>"#;

    const SINGLE: &str = r#"<Package>
      <Properties><DisplayName>WhatsApp</DisplayName><Logo>Assets\StoreLogo.png</Logo></Properties>
      <Applications>
        <Application Id="App" Executable="WhatsApp.Root.exe">
          <uap:VisualElements DisplayName="WhatsApp" Square44x44Logo="Assets\AppList.png" />
        </Application>
      </Applications>
    </Package>"#;

    #[test]
    fn finds_every_application_element_but_not_the_container() {
        assert_eq!(application_blocks(MULTI).len(), 2);
        assert_eq!(application_blocks(SINGLE).len(), 1);
    }

    #[test]
    fn matches_the_application_owning_our_executable() {
        let blocks = application_blocks(MULTI);
        let ours = blocks
            .iter()
            .find(|b| tag_attr(b, "Application", "Executable").as_deref() == Some("SearchHost.exe"))
            .expect("SearchHost application");
        // Not the first block's logo — the one that belongs to our exe.
        assert_eq!(
            tag_attr(ours, "uap:VisualElements", "Square44x44Logo").as_deref(),
            Some(r"Assets\search.png")
        );
    }

    #[test]
    fn unresolvable_resource_names_are_rejected() {
        let blocks = application_blocks(MULTI);
        let ours = blocks
            .iter()
            .find(|b| tag_attr(b, "Application", "Executable").as_deref() == Some("SearchHost.exe"))
            .unwrap();
        let name = tag_attr(ours, "uap:VisualElements", "DisplayName").unwrap();
        assert!(name.starts_with("ms-resource:"), "kept raw for the caller to drop");
    }

    #[test]
    fn single_app_package_exposes_its_package_level_name() {
        assert_eq!(tag_text(SINGLE, "DisplayName").as_deref(), Some("WhatsApp"));
        assert_eq!(application_blocks(SINGLE).len(), 1);
    }
}

#[cfg(target_os = "windows")]
fn clean_process_name(name: &str) -> String {
    let base = name.trim_end_matches(".exe").replace(['_', '-'], " ");
    base.split_whitespace()
        .map(|w| {
            let mut c = w.chars();
            match c.next() {
                Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(target_os = "windows")]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
fn file_description(exe_path: &str) -> Option<String> {
    unsafe {
        let path = wide(exe_path);
        let size = GetFileVersionInfoSizeW(PCWSTR(path.as_ptr()), None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(
            PCWSTR(path.as_ptr()),
            0,
            size,
            data.as_mut_ptr() as *mut _,
        )
        .ok()?;

        // Read the translation table to find the language/codepage pair.
        let mut langs: Vec<(u16, u16)> = Vec::new();
        let mut ptr: *mut core::ffi::c_void = std::ptr::null_mut();
        let mut len: u32 = 0;
        let trans_key = wide("\\VarFileInfo\\Translation");
        if VerQueryValueW(
            data.as_ptr() as *const _,
            PCWSTR(trans_key.as_ptr()),
            &mut ptr,
            &mut len,
        )
        .as_bool()
            && !ptr.is_null()
        {
            let pairs = std::slice::from_raw_parts(ptr as *const u16, (len / 2) as usize);
            for chunk in pairs.chunks_exact(2) {
                langs.push((chunk[0], chunk[1]));
            }
        }
        // Common fallbacks: US English with unicode / multilingual codepages.
        langs.push((0x0409, 0x04B0));
        langs.push((0x0409, 0x04E4));

        for (lang, cp) in langs {
            let key = wide(&format!(
                "\\StringFileInfo\\{:04X}{:04X}\\FileDescription",
                lang, cp
            ));
            let mut sptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let mut slen: u32 = 0;
            if VerQueryValueW(
                data.as_ptr() as *const _,
                PCWSTR(key.as_ptr()),
                &mut sptr,
                &mut slen,
            )
            .as_bool()
                && !sptr.is_null()
                && slen > 1
            {
                let chars = std::slice::from_raw_parts(sptr as *const u16, slen as usize);
                let end = chars.iter().position(|&c| c == 0).unwrap_or(chars.len());
                let s = String::from_utf16_lossy(&chars[..end]);
                if !s.trim().is_empty() {
                    return Some(s.trim().to_string());
                }
            }
        }
        None
    }
}

#[cfg(target_os = "windows")]
fn extract_icon_png(exe_path: &str) -> Option<Vec<u8>> {
    unsafe {
        let path = wide(exe_path);
        let mut shfi = SHFILEINFOW::default();
        SHGetFileInfoW(
            PCWSTR(path.as_ptr()),
            Default::default(),
            Some(&mut shfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if shfi.hIcon.is_invalid() {
            return None;
        }
        let png = icon_to_png(shfi.hIcon);
        DestroyIcon(shfi.hIcon).ok();
        png
    }
}

#[cfg(target_os = "windows")]
unsafe fn icon_to_png(hicon: HICON) -> Option<Vec<u8>> {
    let mut info = ICONINFO::default();
    GetIconInfo(hicon, &mut info).ok()?;

    let result = (|| {
        let mut bmp = BITMAP::default();
        if GetObjectW(
            info.hbmColor,
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bmp as *mut _ as *mut _),
        ) == 0
        {
            return None;
        }
        let (w, h) = (bmp.bmWidth, bmp.bmHeight);
        if w <= 0 || h <= 0 || w > 512 || h > 512 {
            return None;
        }

        let hdc = GetDC(None);
        let mut bi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: 0, // BI_RGB
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        let got = GetDIBits(
            hdc,
            info.hbmColor,
            0,
            h as u32,
            Some(pixels.as_mut_ptr() as *mut _),
            &mut bi,
            DIB_RGB_COLORS,
        );

        // Icons without an alpha channel need their mask bitmap applied.
        let has_alpha = pixels.chunks_exact(4).any(|p| p[3] != 0);
        if got != 0 && !has_alpha && !info.hbmMask.is_invalid() {
            let mut mask_bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: 0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut mask = vec![0u8; (w * h * 4) as usize];
            if GetDIBits(
                hdc,
                info.hbmMask,
                0,
                h as u32,
                Some(mask.as_mut_ptr() as *mut _),
                &mut mask_bi,
                DIB_RGB_COLORS,
            ) != 0
            {
                for (px, mk) in pixels.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
                    px[3] = if mk[0] == 0 { 255 } else { 0 };
                }
            } else {
                for px in pixels.chunks_exact_mut(4) {
                    px[3] = 255;
                }
            }
        }
        ReleaseDC(None, hdc);

        if got == 0 {
            return None;
        }
        // BGRA → RGBA
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2);
        }
        encode_png(w as u32, h as u32, &pixels)
    })();

    if !info.hbmColor.is_invalid() {
        let _ = DeleteObject(info.hbmColor);
    }
    if !info.hbmMask.is_invalid() {
        let _ = DeleteObject(info.hbmMask);
    }
    result
}

#[cfg(target_os = "windows")]
fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, w, h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(out)
}
