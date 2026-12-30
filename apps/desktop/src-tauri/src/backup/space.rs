//! Free disk space, and what the user is told when there is too little.

use std::io::{Error, ErrorKind};
use std::path::Path;

const KB: u64 = 1024;
/// With this much left, a write did not fail because the disk is full.
const NOT_FULL: u64 = 64 * KB * KB;

/// Free bytes for this user on the disk of `folder`, or None when the system
/// does not say. Then nothing is checked first and a full disk shows while
/// writing.
#[cfg(windows)]
fn free_bytes(folder: &Path) -> Option<u64> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let mut name = folder.as_os_str().to_os_string();
    // A network folder needs the separator at the end.
    if !name.to_string_lossy().ends_with(['\\', '/']) {
        name.push("\\");
    }
    let name = HSTRING::from(name.as_os_str());
    let mut free = 0u64;
    // SAFETY: the name and the number live through the call.
    unsafe { GetDiskFreeSpaceExW(&name, Some(&mut free), None, None) }.ok()?;
    Some(free)
}

/// As above. `df` is on every macOS and Linux, and its `-P` output has one
/// form on all of them.
#[cfg(not(windows))]
fn free_bytes(folder: &Path) -> Option<u64> {
    let output = std::process::Command::new("df")
        .env("LC_ALL", "C")
        .arg("-Pk")
        .arg(folder)
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_df(&String::from_utf8_lossy(&output.stdout))
}

/// Free bytes from `df -Pk`: "disk size used available NN% folder". The disk
/// and the folder can hold spaces, so the three numbers before the percent
/// sign mark the place.
#[cfg(any(test, not(windows)))]
fn parse_df(text: &str) -> Option<u64> {
    let words: Vec<&str> = text.lines().nth(1)?.split_whitespace().collect();
    words.windows(4).find_map(|part| {
        let is_number = |word: &str| word.parse::<u64>().is_ok();
        let is_percent = part[3].strip_suffix('%').is_some_and(is_number);
        if !(is_percent && is_number(part[0]) && is_number(part[1])) {
            return None;
        }
        part[2].parse::<u64>().ok()?.checked_mul(KB)
    })
}

/// "3.4 GB", rounded up, in the units Windows Explorer uses.
fn size_text(bytes: u64) -> String {
    let (unit, name) = if bytes < KB * KB * KB { (KB * KB, "MB") } else { (KB * KB * KB, "GB") };
    let tenths = (u128::from(bytes) * 10).div_ceil(u128::from(unit));
    format!("{}.{} {name}", tenths / 10, tenths % 10)
}

fn not_enough(what: &str, needed: u64, free: u64) -> String {
    format!(
        "There is not enough space on the disk. {what} needs {}, but only {} is free. Free up {} more and try again.",
        size_text(needed),
        size_text(free),
        size_text(needed.saturating_sub(free))
    )
}

/// Refuses when the disk of `folder` has less than `needed` bytes free.
pub(super) fn require(folder: &Path, needed: u64, what: &str) -> Result<(), String> {
    match free_bytes(folder) {
        Some(free) if free < needed => Err(not_enough(what, needed, free)),
        _ => Ok(()),
    }
}

/// Why writing into `folder` failed, in words the user can act on.
pub(super) fn write_error(folder: &Path, error: &Error) -> String {
    let too_large = "This drive cannot hold a file this large. A drive formatted as FAT32 stops at 4 GB, so choose another one.";
    match error.kind() {
        ErrorKind::FileTooLarge => too_large.into(),
        // Windows says "disk full" for the FAT32 limit too.
        ErrorKind::StorageFull if free_bytes(folder).is_some_and(|free| free > NOT_FULL) => too_large.into(),
        ErrorKind::StorageFull => "The disk is full. Free up some space and try again.".into(),
        _ => format!("Writing to the disk failed: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_disk_is_named_with_how_much_is_missing() {
        const GB: u64 = 1024 * 1024 * 1024;
        let text = not_enough("The backup", 5 * GB, 2 * GB);
        assert!(text.contains("needs 5.0 GB, but only 2.0 GB is free. Free up 3.0 GB more"), "{text}");
        assert_eq!([size_text(0), size_text(1), size_text(GB + 1)], ["0.0 MB", "0.1 MB", "1.1 GB"]);
        let root = tempfile::tempdir().unwrap();
        assert!(require(root.path(), 1, "The backup").is_ok());
        assert!(require(root.path(), u64::MAX, "The backup").unwrap_err().contains("Free up"));
    }

    #[test]
    fn the_free_space_is_read_from_df() {
        let head = "Filesystem 1024-blocks Used Available Capacity Mounted on\n";
        let read = |line: &str| parse_df(&format!("{head}{line}\n"));
        assert_eq!(read("/dev/disk3s5 1000 400 600 40% /System/Volumes/Data"), Some(600 * 1024));
        assert_eq!(read("//me@host/My Disk 7 1000 400 600 40% /Volumes/My Disk"), Some(600 * 1024));
        assert_eq!(read("map auto_home 0 0 0 100% /home"), Some(0));
        assert_eq!(read("no numbers here"), None);
        assert_eq!(parse_df(""), None);
    }
}
