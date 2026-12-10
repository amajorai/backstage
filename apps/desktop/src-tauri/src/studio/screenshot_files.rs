//! Where screenshots go and what they are called, and the check that keeps
//! delete, reveal and copy to files the app saved itself.
//!
//! Names: `Backstage Screenshot 2026-12-02 at 14.05.33.png`, local time; a
//! name already taken gets ` (2)`, ` (3)` and so on. Files are created with
//! `create_new`, so an existing file (or a link planted under the next name)
//! is never written through. Default folder: `<Pictures>/Backstage`.

use std::io::Write as _;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use super::{StudioError, StudioResult};

const PREFIX: &str = "Backstage Screenshot ";
const EXTENSION: &str = ".png";
/// Highest ` (n)` suffix tried before giving up.
const MAX_SUFFIX: u32 = 9_999;

/// A wall-clock time in the user's time zone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct LocalTime {
    pub year: i32,
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
}

/// `Backstage Screenshot 2026-12-02 at 14.05.33`, without the extension.
pub(crate) fn base_name(time: &LocalTime) -> String {
    format!(
        "{PREFIX}{:04}-{:02}-{:02} at {:02}.{:02}.{:02}",
        time.year, time.month, time.day, time.hour, time.minute, time.second
    )
}

/// The file name for attempt `n` (1 is the plain name).
pub(crate) fn file_name(base: &str, n: u32) -> String {
    if n <= 1 {
        format!("{base}{EXTENSION}")
    } else {
        format!("{base} ({n}){EXTENSION}")
    }
}

fn all_digits(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|b| b.is_ascii_digit())
}

/// True only for a name `file_name(base_name(..), n)` can produce.
pub(crate) fn is_app_screenshot_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix(PREFIX) else {
        return false;
    };
    let Some(rest) = rest.strip_suffix(EXTENSION) else {
        return false;
    };
    // "2026-12-02 at 14.05.33" is 22 characters; a suffix " (n)" may follow.
    if rest.len() < 22 || !rest.is_char_boundary(22) {
        return false;
    }
    let (stamp, suffix) = rest.split_at(22);
    if !stamp.is_ascii() {
        return false;
    }
    let date_ok = all_digits(&stamp[0..4], 4)
        && &stamp[4..5] == "-"
        && all_digits(&stamp[5..7], 2)
        && &stamp[7..8] == "-"
        && all_digits(&stamp[8..10], 2)
        && &stamp[10..14] == " at "
        && all_digits(&stamp[14..16], 2)
        && &stamp[16..17] == "."
        && all_digits(&stamp[17..19], 2)
        && &stamp[19..20] == "."
        && all_digits(&stamp[20..22], 2);
    if !date_ok {
        return false;
    }
    if suffix.is_empty() {
        return true;
    }
    let Some(number) = suffix.strip_prefix(" (").and_then(|s| s.strip_suffix(')')) else {
        return false;
    };
    !number.is_empty()
        && number.len() <= 4
        && number.bytes().all(|b| b.is_ascii_digit())
        && !number.starts_with('0')
        && number.parse::<u32>().map(|n| n >= 2).unwrap_or(false)
}

/// Writes `bytes` to a new file in `folder` named after `base`, taking the
/// first free name. Returns the path. A half-written file is removed.
pub(crate) fn write_new_file(folder: &Path, base: &str, bytes: &[u8]) -> std::io::Result<PathBuf> {
    for n in 1..=MAX_SUFFIX {
        let path = folder.join(file_name(base, n));
        let mut file = match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        };
        if let Err(error) = file.write_all(bytes).and_then(|_| file.flush()) {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err(error);
        }
        return Ok(path);
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "every screenshot name for this second is taken",
    ))
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

/// `<Pictures>/Backstage`, or `<home>/Pictures/Backstage` where the system
/// names no Pictures folder.
pub(crate) fn default_folder(app: &AppHandle) -> StudioResult<PathBuf> {
    let pictures = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().home_dir().map(|home| home.join("Pictures")))
        .map_err(|e| StudioError::new(format!("Cannot find the Pictures folder: {e}")))?;
    Ok(pictures.join("Backstage"))
}

/// The folder screenshots are saved to (the setting, or the default),
/// created when missing.
pub(crate) fn save_folder(app: &AppHandle, setting: Option<&str>) -> StudioResult<PathBuf> {
    let folder = match setting {
        Some(path) => {
            let folder = checked_folder_setting(path)?;
            refuse_protected_folder(app, &folder)?;
            folder
        }
        None => default_folder(app)?,
    };
    std::fs::create_dir_all(&folder)
        .map_err(|e| StudioError::new(format!("Cannot create the screenshot folder: {e}")))?;
    Ok(folder)
}

/// A save folder chosen in Settings: an absolute path without NUL.
pub(crate) fn checked_folder_setting(path: &str) -> StudioResult<PathBuf> {
    let folder = PathBuf::from(path);
    if path.is_empty() || path.len() > 4096 || path.contains('\0') || !folder.is_absolute() {
        return Err(StudioError::new("The screenshot folder must be a full folder path."));
    }
    Ok(folder)
}

/// Refuses a save folder in a secret, startup or login folder, the folders
/// the window's own fs access is denied. Checked as typed and with links
/// resolved, at the time of each write too, so an older saved setting is
/// held to it as well.
pub(crate) fn refuse_protected_folder(app: &AppHandle, folder: &Path) -> StudioResult<()> {
    crate::protected_paths::refuse_denied_path(app, folder, "Backstage does not save screenshots in that folder.")?;
    Ok(())
}

/// Checks a path the webview sent for delete, reveal or copy: a regular
/// file (not a link) whose name the app makes, directly inside the current
/// save folder. The returned path is built from the save folder and the
/// checked name, never from the text that was sent (and has no `\\?\`
/// prefix, which Explorer would not take).
pub(crate) fn saved_screenshot(app: &AppHandle, setting: Option<&str>, path: &str) -> StudioResult<PathBuf> {
    let refused = || StudioError::new("That is not a screenshot Backstage saved.");
    if path.is_empty() || path.len() > 4096 || path.contains('\0') {
        return Err(refused());
    }
    let given = Path::new(path);
    if !given.is_absolute() {
        return Err(refused());
    }
    let name = given.file_name().and_then(|n| n.to_str()).ok_or_else(refused)?;
    if !is_app_screenshot_name(name) {
        return Err(refused());
    }
    let meta = std::fs::symlink_metadata(given).map_err(|_| StudioError::new("The screenshot is no longer there."))?;
    if !meta.file_type().is_file() {
        return Err(refused());
    }
    let folder = save_folder(app, setting)?;
    let canonical_folder = std::fs::canonicalize(&folder).map_err(|_| refused())?;
    let canonical_given = std::fs::canonicalize(given).map_err(|_| refused())?;
    if canonical_given != canonical_folder.join(name) || canonical_given.parent() != Some(canonical_folder.as_path()) {
        return Err(refused());
    }
    Ok(folder.join(name))
}

// ---------------------------------------------------------------------------
// Local time (no date crate: the OS converts)
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
pub(crate) fn local_now() -> LocalTime {
    #[repr(C)]
    #[derive(Default)]
    struct SystemTime {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        milliseconds: u16,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLocalTime(time: *mut SystemTime);
    }
    let mut now = SystemTime::default();
    // SAFETY: GetLocalTime writes one SYSTEMTIME, which `now` is.
    unsafe { GetLocalTime(&mut now) };
    LocalTime {
        year: now.year as i32,
        month: now.month as u32,
        day: now.day as u32,
        hour: now.hour as u32,
        minute: now.minute as u32,
        second: now.second as u32,
    }
}

#[cfg(unix)]
pub(crate) fn local_now() -> LocalTime {
    use std::ffi::{c_char, c_int, c_long};

    /// `struct tm` of glibc and macOS (both have tm_gmtoff and tm_zone).
    /// Some fields are only there for the layout.
    #[allow(dead_code)]
    #[repr(C)]
    struct Tm {
        sec: c_int,
        min: c_int,
        hour: c_int,
        mday: c_int,
        mon: c_int,
        year: c_int,
        wday: c_int,
        yday: c_int,
        isdst: c_int,
        gmtoff: c_long,
        zone: *const c_char,
    }
    extern "C" {
        fn localtime_r(time: *const i64, result: *mut Tm) -> *mut Tm;
    }
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let mut tm = Tm {
        sec: 0,
        min: 0,
        hour: 0,
        mday: 1,
        mon: 0,
        year: 70,
        wday: 0,
        yday: 0,
        isdst: 0,
        gmtoff: 0,
        zone: std::ptr::null(),
    };
    // SAFETY: time_t is 64-bit on the 64-bit targets Backstage ships, and
    // localtime_r writes one `struct tm` into `tm`, which has its layout.
    // On failure it returns null and `tm` keeps the epoch set above.
    unsafe { localtime_r(&seconds, &mut tm) };
    LocalTime {
        year: tm.year + 1900,
        month: (tm.mon + 1).clamp(1, 12) as u32,
        day: tm.mday.clamp(1, 31) as u32,
        hour: tm.hour.clamp(0, 23) as u32,
        minute: tm.min.clamp(0, 59) as u32,
        second: tm.sec.clamp(0, 60) as u32,
    }
}

#[cfg(not(any(target_os = "windows", unix)))]
pub(crate) fn local_now() -> LocalTime {
    LocalTime { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 }
}

#[cfg(test)]
#[path = "screenshot_files_tests.rs"]
mod tests;
