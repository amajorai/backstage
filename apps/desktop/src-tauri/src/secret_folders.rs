//! The folders that hold secrets, and the file access deny that keeps the
//! window out of them whatever the letter case.
//!
//! `capabilities/default.json` denies `$APPDATA/secure_storage` and the old
//! app folder's `secure_storage` (`$DATA/pub.youtube.desktop/...`) to the
//! fs plugin. Its matcher is case sensitive (tauri `scope/fs.rs`: the glob
//! `MatchOptions` keep `case_sensitive: true`), and a path that does not
//! exist yet is matched as typed, not canonicalized. On Windows and macOS the
//! disk is case blind, so `.../SECURE_STORAGE/x.enc` would pass that deny
//! while `$HOME/**` allows it. At startup `deny_window_access` adds the same
//! folders again as patterns in which every letter matches either case,
//! through a capability added at runtime: the fs plugin builds its deny list
//! from those patterns without escaping them, so the classes hold.
//!
//! Windows also reaches a folder through other names: its 8.3 short name
//! (`SECURE~1`), the name with trailing dots or spaces (dropped by the OS), a
//! `::$INDEX_ALLOCATION` stream suffix, and short names of any parent
//! (`COMBAC~1.DES`). A path that does not exist yet is matched as typed, so
//! `alias_patterns` denies those leaf names under any folder below the fs
//! allow roots, whatever the parents are called.

use std::path::{Component, Path, PathBuf, Prefix, MAIN_SEPARATOR};

use tauri::ipc::CapabilityBuilder;
use tauri::Manager;

/// The folder in the app data folder that holds the master key and the
/// encrypted entries.
pub(crate) const SECURE_STORAGE_DIR: &str = "secure_storage";
/// The app data folder of the app before the rebrand, next to the current
/// one. `data_migration` copies it, so it stays on disk.
const LEGACY_APP_DIR: &str = "pub.youtube.desktop";
/// The runtime capability that carries the deny.
const CAPABILITY_ID: &str = "secret-folders-deny";
/// Folders below the home folder that hold other programs' secrets: SSH and
/// GPG keys, cloud logins, and browser profiles on macOS and Firefox. The fs
/// allow list has `$HOME/**` for files the user picks, so these are denied
/// on top of it.
const HOME_SECRET_DIRS: &[&str] = &[
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".docker",
    ".config/gh",
    ".config/gcloud",
    "AppData/Roaming/Mozilla",
    "Library/Keychains",
    "Library/Cookies",
    "Library/Application Support/Google/Chrome",
    "Library/Application Support/Microsoft Edge",
    "Library/Application Support/Firefox",
];
/// The profile folder of Chromium browsers on Windows
/// (`AppData/Local/<vendor>/<browser>/User Data`), denied at any depth.
const BROWSER_PROFILE_DIR: &str = "User Data";

/// The old app's data folder: a sibling of the current one.
pub(crate) fn legacy_data_dir(app_data_dir: &Path) -> Option<PathBuf> {
    app_data_dir.parent().map(|data_dir| data_dir.join(LEGACY_APP_DIR))
}

/// Every folder the window must never read or write, with what is in it.
pub(crate) fn protected_dirs(app_data_dir: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![app_data_dir.join(SECURE_STORAGE_DIR)];
    if let Some(legacy) = legacy_data_dir(app_data_dir) {
        dirs.push(legacy.join(SECURE_STORAGE_DIR));
    }
    dirs
}

/// Adds the case blind deny for `protected_dirs` to the fs scope of every
/// window. Runs first in `setup`, before the page can call the fs plugin.
pub(crate) fn deny_window_access(app: &tauri::AppHandle) -> tauri::Result<()> {
    let app_data_dir = app.path().app_data_dir()?;
    // The roots of the fs allow list that hold the protected folders
    // (`$HOME/**`, `$APPDATA/**` in `capabilities/default.json`).
    let home = app.path().home_dir()?;
    let roots = [home.clone(), app_data_dir.clone()];
    let deny: Vec<serde_json::Value> = protected_dirs(&app_data_dir)
        .iter()
        .flat_map(|dir| deny_patterns(dir))
        .chain(alias_patterns(&roots))
        .chain(home_secret_patterns(&home))
        .map(|path| serde_json::json!({ "path": path }))
        .collect();
    app.add_capability(
        CapabilityBuilder::new(CAPABILITY_ID)
            .window(crate::security::MAIN_WINDOW_LABEL)
            .permission_scoped("fs:scope", Vec::<serde_json::Value>::new(), deny),
    )
}

/// Glob patterns that match `dir` and everything in it, in any letter case,
/// both as given and as canonicalized (on Windows the `\\?\` form the fs
/// plugin compares an existing path in), with either case of a drive letter.
pub(crate) fn deny_patterns(dir: &Path) -> Vec<String> {
    let mut patterns = Vec::new();
    for base in blind_forms(dir) {
        let all_inside = format!("{base}{MAIN_SEPARATOR}**");
        push_unique(&mut patterns, [base, all_inside]);
    }
    patterns
}

/// Glob patterns that match the other names of a `secure_storage` folder
/// (see the module note) and everything in it, at any depth below each of
/// `roots`. Over-denies on purpose: any folder below the roots named
/// `secure_storage` followed by a dot, space or colon, or that looks like its
/// short name, is kept from the window.
pub(crate) fn alias_patterns(roots: &[PathBuf]) -> Vec<String> {
    let leaves = leaf_aliases(SECURE_STORAGE_DIR);
    let mut patterns = Vec::new();
    for root in roots {
        for base in blind_forms(root) {
            for leaf in &leaves {
                let folder = format!("{base}{MAIN_SEPARATOR}**{MAIN_SEPARATOR}{leaf}");
                let all_inside = format!("{folder}{MAIN_SEPARATOR}**");
                push_unique(&mut patterns, [folder, all_inside]);
            }
        }
    }
    patterns
}

/// Case blind patterns for `HOME_SECRET_DIRS` below `home` and for every
/// `User Data` folder at any depth below it, with what is in them. An
/// existing file is canonicalized before the match, so its short name or a
/// trailing dot leads back to these patterns.
pub(crate) fn home_secret_patterns(home: &Path) -> Vec<String> {
    let mut patterns = Vec::new();
    for dir in HOME_SECRET_DIRS {
        let path = dir.split('/').fold(home.to_path_buf(), |path, part| path.join(part));
        push_unique(&mut patterns, deny_patterns(&path));
    }
    let mut leaf = String::new();
    for c in BROWSER_PROFILE_DIR.chars() {
        push_either_case(&mut leaf, c);
    }
    for base in blind_forms(home) {
        let folder = format!("{base}{MAIN_SEPARATOR}**{MAIN_SEPARATOR}{leaf}");
        let all_inside = format!("{folder}{MAIN_SEPARATOR}**");
        push_unique(&mut patterns, [folder, all_inside]);
    }
    patterns
}

/// Every name Windows accepts for a folder called `name`, as case blind
/// glob patterns for one path component.
fn leaf_aliases(name: &str) -> Vec<String> {
    let blind = |text: &str| {
        let mut pattern = String::new();
        for c in text.chars() {
            push_either_case(&mut pattern, c);
        }
        pattern
    };
    // An 8.3 short name starts with the first six letters or digits of the
    // long name (`SECURE~1`), or after many clashes with two of them and
    // four hex digits (`SE1F2A~1`).
    let basis: String = name.chars().filter(char::is_ascii_alphanumeric).collect();
    let first = |count: usize| basis.chars().take(count).collect::<String>();
    vec![
        blind(name),
        // Trailing dots and spaces, and a `::$INDEX_ALLOCATION` suffix.
        format!("{}[.: ]*", blind(name)),
        format!("{}~*", blind(&first(6))),
        format!("{}????~*", blind(&first(2))),
    ]
}

/// `path` as case blind patterns, both as given and canonicalized (on
/// Windows the `\\?\` form the fs plugin compares an existing path in).
fn blind_forms(path: &Path) -> Vec<String> {
    let mut forms = vec![path.to_path_buf()];
    if let Some(canonical) = canonical_form(path) {
        if canonical != path {
            forms.push(canonical);
        }
    }
    let mut patterns = Vec::new();
    for form in &forms {
        push_unique(&mut patterns, case_blind(form));
    }
    patterns
}

fn push_unique(patterns: &mut Vec<String>, more: impl IntoIterator<Item = String>) {
    for pattern in more {
        if !patterns.contains(&pattern) {
            patterns.push(pattern);
        }
    }
}

/// `path` with its longest existing part canonicalized and the rest added
/// back unchanged (the folder may not exist yet).
fn canonical_form(path: &Path) -> Option<PathBuf> {
    let mut existing = path;
    let mut missing = Vec::new();
    loop {
        if let Ok(canonical) = existing.canonicalize() {
            return Some(missing.iter().rev().fold(canonical, |p, name| p.join(name)));
        }
        missing.push(existing.file_name()?);
        existing = existing.parent()?;
    }
}

/// `path` as glob patterns in which every letter matches either case and
/// every other glob character matches only itself. The prefix (drive or
/// share) stays as it is, since a glob class there would stop it being read
/// as one; a drive letter gives one pattern per case instead.
fn case_blind(path: &Path) -> Vec<String> {
    let mut prefixes = vec![String::new()];
    let mut rest = String::new();
    for component in path.components() {
        match component {
            Component::Prefix(prefix) => {
                prefixes = prefix_cases(prefix.kind(), &prefix.as_os_str().to_string_lossy());
            }
            Component::RootDir => rest.push(MAIN_SEPARATOR),
            Component::Normal(name) => {
                if !(rest.is_empty() || rest.ends_with(MAIN_SEPARATOR)) {
                    rest.push(MAIN_SEPARATOR);
                }
                for c in name.to_string_lossy().chars() {
                    push_either_case(&mut rest, c);
                }
            }
            Component::CurDir | Component::ParentDir => {}
        }
    }
    prefixes.into_iter().map(|prefix| format!("{prefix}{rest}")).collect()
}

/// A Windows prefix with its drive letter in upper and in lower case (`C:`,
/// `\\?\C:`); any other prefix as it is.
fn prefix_cases(kind: Prefix<'_>, raw: &str) -> Vec<String> {
    let (head, letter) = match kind {
        Prefix::Disk(letter) => ("", letter),
        Prefix::VerbatimDisk(letter) => (r"\\?\", letter),
        _ => return vec![raw.to_string()],
    };
    [letter.to_ascii_uppercase(), letter.to_ascii_lowercase()]
        .iter()
        .map(|letter| format!("{head}{}:", *letter as char))
        .collect()
}

/// The one char `chars` holds, if it holds exactly one.
fn only_char(mut chars: impl Iterator<Item = char>) -> Option<char> {
    match (chars.next(), chars.next()) {
        (Some(only), None) => Some(only),
        _ => None,
    }
}

fn push_either_case(pattern: &mut String, c: char) {
    match (only_char(c.to_lowercase()), only_char(c.to_uppercase())) {
        (Some(lower), Some(upper)) if lower != upper => {
            pattern.push('[');
            pattern.push(lower);
            pattern.push(upper);
            if c != lower && c != upper {
                pattern.push(c);
            }
            pattern.push(']');
        }
        // `[`, `]`, `*` and `?` match only themselves inside a class.
        _ if matches!(c, '[' | ']' | '*' | '?') => {
            pattern.push('[');
            pattern.push(c);
            pattern.push(']');
        }
        _ => pattern.push(c),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::scope::fs::Pattern;

    /// Every pattern for every protected folder, compiled as the fs plugin
    /// compiles a scope entry (`Pattern::new`, no escaping).
    fn deny_list(app_data_dir: &Path) -> Vec<Pattern> {
        protected_dirs(app_data_dir)
            .iter()
            .flat_map(|dir| deny_patterns(dir))
            .map(|pattern| Pattern::new(&pattern).expect("valid glob"))
            .collect()
    }

    /// Matched as tauri's fs scope matches (tauri `scope/fs.rs`): case
    /// sensitive, a `*` never crosses a separator. A leading dot is taken
    /// literally, the stricter of the two settings tauri can use.
    fn denied(list: &[Pattern], path: &Path) -> bool {
        let options = glob::MatchOptions {
            case_sensitive: true,
            require_literal_separator: true,
            require_literal_leading_dot: true,
        };
        let path: PathBuf = path.components().collect();
        list.iter().any(|pattern| pattern.matches_path_with(&path, options))
    }

    /// `path` with every folder and file name upper cased and a drive letter
    /// lower cased, as a page could type it.
    fn recased(path: &Path) -> PathBuf {
        path.components()
            .map(|component| match component {
                Component::Normal(name) => name.to_string_lossy().to_uppercase().into(),
                Component::Prefix(prefix) => prefix.as_os_str().to_string_lossy().to_lowercase().into(),
                other => other.as_os_str().to_os_string(),
            })
            .collect()
    }

    #[test]
    fn the_secret_folders_are_denied_in_any_letter_case() {
        let root = tempfile::tempdir().expect("temp dir");
        let app_data = root.path().join("Roaming").join("backstage.desktop");
        std::fs::create_dir_all(app_data.join(SECURE_STORAGE_DIR)).expect("folder");
        let list = deny_list(&app_data);

        let current = app_data.join(SECURE_STORAGE_DIR);
        let legacy = root.path().join("Roaming").join(LEGACY_APP_DIR).join(SECURE_STORAGE_DIR);
        for dir in [&current, &legacy] {
            assert!(denied(&list, dir), "{}", dir.display());
            assert!(denied(&list, &dir.join("token.enc")));
            // Upper cased base folders and a file that does not exist yet:
            // matched as typed at runtime, so the classes must catch it.
            assert!(denied(&list, &recased(dir)));
            assert!(denied(&list, &recased(&dir.join("new.enc"))));
        }
        // The canonical form (on Windows `\\?\C:\...`) is covered too.
        let canonical = current.canonicalize().expect("canonical");
        assert!(denied(&list, &recased(&canonical.join("new.enc"))));
    }

    #[test]
    fn other_app_data_stays_reachable() {
        let root = tempfile::tempdir().expect("temp dir");
        let app_data = root.path().join("Roaming").join("backstage.desktop");
        let list = deny_list(&app_data);

        assert!(!denied(&list, &app_data.join("projects").join("thumb.png")));
        assert!(!denied(&list, &app_data.join("secure_storage_old").join("x.enc")));
        assert!(!denied(&list, &app_data.join("settings.json")));
        assert!(!denied(&list, &root.path().join("Roaming").join(LEGACY_APP_DIR).join("db.sqlite")));
    }

    #[test]
    fn windows_aliases_of_the_folder_are_denied_under_any_parent() {
        let root = tempfile::tempdir().expect("temp dir");
        let home = root.path().join("home");
        let roaming = home.join("AppData").join("Roaming");
        let app_data = roaming.join("com.backstage.desktop");
        let list: Vec<Pattern> = alias_patterns(&[home.clone(), app_data.clone()])
            .iter()
            .map(|pattern| Pattern::new(pattern).expect("valid glob"))
            .collect();

        for path in [
            // Short names of a parent, with the real folder name below.
            roaming.join("COMBAC~1.DES").join(SECURE_STORAGE_DIR).join("new.enc"),
            roaming.join("PUBYOU~1.DES").join("SECURE_STORAGE").join("new.enc"),
            // Names Windows maps to the folder itself.
            app_data.join("secure_storage.").join("new.enc"),
            app_data.join("Secure_Storage . .").join("new.enc"),
            app_data.join("secure_storage::$INDEX_ALLOCATION").join("new.enc"),
            app_data.join("SECURE~1").join("new.enc"),
            app_data.join("secure~2").join("token.enc"),
            app_data.join("SE1F2A~1").join("new.enc"),
            app_data.join("SECURE~1"),
            recased(&app_data.join("secure~1").join("new.enc")),
        ] {
            assert!(denied(&list, &path), "{}", path.display());
        }
        for path in [
            app_data.join("recordings").join("p1").join("display.mp4"),
            app_data.join("preset-images").join("a.png"),
            app_data.join("settings.json"),
            home.join("Documents").join("secure.png"),
            home.join("Pictures").join("Backstage").join("shot.png"),
        ] {
            assert!(!denied(&list, &path), "{}", path.display());
        }
    }

    #[test]
    fn keys_cloud_logins_and_browser_profiles_in_home_are_denied() {
        let root = tempfile::tempdir().expect("temp dir");
        let home = root.path().join("home");
        std::fs::create_dir_all(home.join(".ssh")).expect("folder");
        let list: Vec<Pattern> = home_secret_patterns(&home)
            .iter()
            .map(|pattern| Pattern::new(pattern).expect("valid glob"))
            .collect();

        let local = home.join("AppData").join("Local");
        for path in [
            home.join(".ssh").join("id_ed25519"),
            home.join(".ssh"),
            recased(&home.join(".ssh").join("id_rsa")),
            home.join(".ssh").canonicalize().expect("canonical").join("config"),
            home.join(".gnupg").join("private-keys-v1.d").join("a.key"),
            home.join(".aws").join("credentials"),
            home.join(".config").join("gh").join("hosts.yml"),
            local.join("Google").join("Chrome").join("User Data").join("Default").join("Cookies"),
            local.join("Microsoft").join("Edge").join("USER DATA").join("Local State"),
            home.join("AppData").join("Roaming").join("Mozilla").join("Firefox").join("profiles.ini"),
            home.join("Library").join("Application Support").join("Google").join("Chrome").join("Default"),
            home.join("Library").join("Keychains").join("login.keychain-db"),
        ] {
            assert!(denied(&list, &path), "{}", path.display());
        }
        for path in [
            home.join("Videos").join("take1.mp4"),
            home.join("Documents").join("ssh notes.txt"),
            home.join("Pictures").join("User Data.png"),
            home.join(".config").join("other").join("a.json"),
            local.join("Temp").join("clip.mov"),
        ] {
            assert!(!denied(&list, &path), "{}", path.display());
        }
    }

    #[test]
    fn glob_characters_in_a_folder_name_match_only_themselves() {
        let base = Path::new("x").join("a[b]*?");
        let patterns = case_blind(&base);
        assert_eq!(patterns.len(), 1);
        let pattern = Pattern::new(&patterns[0]).expect("valid glob");
        assert!(pattern.matches_path(&Path::new("X").join("A[B]*?")));
        assert!(!pattern.matches_path(&Path::new("x").join("ab")));
        assert!(!pattern.matches_path(&Path::new("x").join("a[b]zz")));
    }

    #[test]
    fn a_drive_letter_gives_one_pattern_per_case() {
        assert_eq!(prefix_cases(Prefix::Disk(b'C'), "C:"), vec!["C:".to_string(), "c:".to_string()]);
        assert_eq!(
            prefix_cases(Prefix::VerbatimDisk(b'd'), r"\\?\d:"),
            vec![r"\\?\D:".to_string(), r"\\?\d:".to_string()]
        );
        let share = Prefix::UNC(std::ffi::OsStr::new("server"), std::ffi::OsStr::new("share"));
        assert_eq!(prefix_cases(share, r"\\server\share"), vec![r"\\server\share".to_string()]);
    }

    #[test]
    fn the_old_app_folder_is_next_to_the_current_one() {
        let app_data = Path::new("data").join("backstage.desktop");
        assert_eq!(legacy_data_dir(&app_data), Some(Path::new("data").join(LEGACY_APP_DIR)));
    }
}
