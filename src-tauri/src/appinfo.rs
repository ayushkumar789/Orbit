//! Resolves a process exe into a human display name (version-info FileDescription)
//! and a base64 PNG of its icon.

use base64::Engine;
use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    DIB_RGB_COLORS,
};
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

pub struct AppInfo {
    pub display_name: String,
    pub icon: Option<String>,
}

pub fn resolve(exe_path: &str, process_name: &str) -> AppInfo {
    let display_name = file_description(exe_path)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| clean_process_name(process_name));
    AppInfo {
        display_name,
        icon: extract_icon_png(exe_path)
            .map(|png| base64::engine::general_purpose::STANDARD.encode(png)),
    }
}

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

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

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
