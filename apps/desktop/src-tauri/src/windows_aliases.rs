//! Other names Windows gives a folder, denied at any depth on the drives
//! that hold a protected folder.
//!
//! The fs plugin canonicalizes a path only when it exists (plugin-fs
//! `is_forbidden`), so a new file is matched as the page typed it. When Rust
//! then opens the typed path, Win32 resolves names the matcher compares as
//! plain text.
//!
//! - A trailing dot or space of a name is dropped (`Startup.`, `.ssh `).
//! - `name::$INDEX_ALLOCATION` names the folder `name`, and `file::$DATA`
//!   names the file itself.
//! - An 8.3 short name (`STARTU~1`, `COMBAC~1.DES`) names its long folder.
//! - The junctions kept for old programs (`Application Data`, `My Documents`,
//!   `Start Menu`, `Documents and Settings` and others) lead into a profile
//!   or into `ProgramData`.
//!
//! After a pick of the home folder, `...\Startup.\x.cmd` or
//! `...\.ssh.\authorized_keys` would match no deny pattern and still land in
//! the protected folder. `windows_alias_names` denies every such name at any
//! depth on each drive. A name with a trailing dot or space, or with a colon,
//! is denied both as a folder and as a file (`.gitconfig.` writes
//! `.gitconfig`). A short name is denied only as a folder on the way: a short
//! name of an existing file is canonicalized before the match, and a new file
//! with such a name gets exactly that name, so `clip~1.mp4` stays usable. The
//! app's own folders, recordings and picked folders have normal long names
//! and are not affected.
//!
//! An existing path is canonicalized to its long names before every check,
//! so the asset protocol, which serves only existing files, and checks on
//! canonical paths never meet these names. The asset deny gets them anyway,
//! as a second line.

use std::path::{Component, Path, PathBuf, Prefix, MAIN_SEPARATOR};

use crate::secret_folders::{blind, push_unique};

/// Names Windows reads as another name, denied as a folder and as a file: a
/// trailing dot, a trailing space, and a stream suffix after a colon.
pub(crate) const RENAMED: &[&str] = &["*.", "* ", "*:*"];
/// An 8.3 short name has a tilde and a digit (`STARTU~1`, `COMBAC~1.DES`),
/// denied as a folder on the way only.
pub(crate) const SHORT_NAME: &str = "*~[0-9]*";
/// Junctions Windows keeps for old programs, each leading to a folder with
/// protected folders below it. Matched in any letter case.
pub(crate) const LEGACY_JUNCTIONS: &[&str] = &[
    // `C:\Users`.
    "Documents and Settings",
    // `C:\ProgramData`, which holds the Startup folder of all users.
    "All Users",
    // `AppData\Roaming` in a profile, `ProgramData` itself in `ProgramData`.
    "Application Data",
    // `AppData\Local`.
    "Local Settings",
    // `Documents`, which holds the PowerShell profile folders.
    "My Documents",
    // The Start menu folder, which holds the Startup folder.
    "Start Menu",
];

/// Fs deny patterns for the alias names at any depth on the drives of
/// `paths`. Empty off Windows, where a path has no drive.
pub(crate) fn windows_alias_names(paths: &[&Path]) -> Vec<String> {
    alias_names_below(&drive_bases(paths))
}

/// Deny patterns for the alias names at any depth below each of `bases`.
pub(crate) fn alias_names_below(bases: &[String]) -> Vec<String> {
    let junctions: Vec<String> = LEGACY_JUNCTIONS.iter().map(|name| blind(name)).collect();
    let mut patterns = Vec::new();
    for base in bases {
        let below = |name: &str| format!("{base}{MAIN_SEPARATOR}**{MAIN_SEPARATOR}{name}");
        for name in RENAMED.iter().copied().chain(junctions.iter().map(String::as_str)) {
            let folder = below(name);
            let all_inside = format!("{folder}{MAIN_SEPARATOR}**");
            push_unique(&mut patterns, [folder, all_inside]);
        }
        push_unique(&mut patterns, [format!("{}{MAIN_SEPARATOR}**", below(SHORT_NAME))]);
    }
    patterns
}

/// Asset protocol deny entries for the alias names at any depth below the
/// home folder, as `$HOME` relative config entries. Empty off Windows.
pub(crate) fn asset_alias_entries(home_variable: &str) -> Vec<PathBuf> {
    if !cfg!(windows) {
        return Vec::new();
    }
    alias_names_below(&[home_variable.to_string()]).into_iter().map(PathBuf::from).collect()
}

/// The drive of each of `paths` in both letter cases (`C:`, `c:`), once
/// each. tauri adds the `\\?\C:` form of every pattern itself
/// (`push_pattern`). A path without a drive letter adds nothing.
pub(crate) fn drive_bases(paths: &[&Path]) -> Vec<String> {
    let mut bases = Vec::new();
    for path in paths {
        let Some(Component::Prefix(prefix)) = path.components().next() else {
            continue;
        };
        if let Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) = prefix.kind() {
            let cases = [letter.to_ascii_uppercase(), letter.to_ascii_lowercase()];
            push_unique(&mut bases, cases.iter().map(|letter| format!("{}:", *letter as char)));
        }
    }
    bases
}

#[cfg(test)]
#[path = "windows_aliases_tests.rs"]
mod tests;
