//! The folders that hold secrets, and the file access deny that keeps the
//! window out of them whatever the letter case.
//!
//! `capabilities/default.json` denies `$APPDATA/secure_storage` and the old
//! app folder's `secure_storage` (`$DATA/pub.youtube.desktop/...`) to the
//! fs plugin. Its matcher is case sensitive (tauri `scope/fs.rs`: the glob
//! `MatchOptions` keep `case_sensitive: true`), and a path that does not
//! exist yet is matched as typed, not canonicalized. On Windows and macOS the
//! disk is case blind, so `.../SECURE_STORAGE/x.enc` would pass that deny
//! while a folder the user picked above it allows it. At startup `deny_window_access` adds the same
//! folders again as patterns in which every letter matches either case,
//! through a capability added at runtime: the fs plugin builds its deny list
//! from those patterns without escaping them, so the classes hold.
//!
//! Windows also reaches a folder through other names: its 8.3 short name
//! (`SECURE~1`), the name with trailing dots or spaces (dropped by the OS), a
//! `::$INDEX_ALLOCATION` stream suffix, and short names of any parent
//! (`COMBAC~1.DES`). A path that does not exist yet is matched as typed, so
//! `alias_patterns` denies those leaf names under any folder below the home
//! and app data folders, whatever the parents are called, and
//! `windows_aliases` denies such names at any depth on the drives that hold a
//! protected folder, for the other folders here.
//!
//! The same capability also carries `protected_paths::startup_patterns`, the
//! login, shell start, PATH, shortcut and credential paths below the home
//! folder, and `protected_paths::file_name_patterns`, `.env` and shortcut
//! files on every drive.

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
/// GPG keys, cloud and registry logins (`.docker/config.json`), the GitHub
/// CLI token, editor token stores, password stores, and browser profiles. A
/// folder the user picks in a dialog is added to the fs and asset protocol
/// scopes, so these are denied on top of any pick.
pub(crate) const HOME_SECRET_DIRS: &[&str] = &[
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".docker",
    // GitHub CLI and gcloud logins, on Linux and macOS and on Windows.
    ".config/gh",
    ".config/gcloud",
    "AppData/Roaming/GitHub CLI",
    "AppData/Roaming/gcloud",
    // Registry, database, vault and sync logins, and password stores.
    ".cargo/credentials",
    ".cargo/credentials.toml",
    ".m2/settings.xml",
    ".pgpass",
    ".vault-token",
    ".terraform.d",
    ".config/rclone",
    ".password-store",
    ".local/share/keyrings",
    // Browser profiles. Chromium browsers on Windows keep theirs in a
    // `User Data` folder, denied at any depth (`ANY_DEPTH_DIRS`).
    "AppData/Roaming/Mozilla",
    "AppData/Roaming/Opera Software",
    ".mozilla",
    ".config/google-chrome",
    ".config/chromium",
    ".config/BraveSoftware",
    ".config/microsoft-edge",
    ".config/vivaldi",
    ".var/app",
    "snap/firefox",
    "snap/chromium",
    "Library/Keychains",
    "Library/Cookies",
    "Library/Safari",
    "Library/Application Support/Google/Chrome",
    "Library/Application Support/Microsoft Edge",
    "Library/Application Support/Firefox",
    "Library/Application Support/BraveSoftware",
    "Library/Application Support/Arc",
    "Library/Application Support/Vivaldi",
    "Library/Application Support/com.operasoftware.Opera",
    // VS Code keeps its secret storage (`User/globalStorage/state.vscdb`)
    // and the key for it (`Local State`) in its settings folder.
    "AppData/Roaming/Code",
    "Library/Application Support/Code",
    ".config/Code",
    // JetBrains IDEs keep tokens and the password store in these.
    "AppData/Roaming/JetBrains",
    "AppData/Local/JetBrains",
    "Library/Application Support/JetBrains",
    ".config/JetBrains",
    ".local/share/JetBrains",
    // Windows keeps the keys that unlock saved passwords (DPAPI) and the
    // Credential Manager files here.
    "AppData/Roaming/Microsoft/Protect",
    "AppData/Roaming/Microsoft/Credentials",
    "AppData/Local/Microsoft/Credentials",
    "AppData/Roaming/Microsoft/Vault",
    "AppData/Local/Microsoft/Vault",
    // Chat apps keep their login tokens in these.
    "AppData/Roaming/discord",
    "AppData/Roaming/Slack",
    "AppData/Roaming/Telegram Desktop",
    ".config/discord",
    ".config/Slack",
    ".local/share/TelegramDesktop",
    "Library/Application Support/discord",
    "Library/Application Support/Slack",
    "Library/Application Support/Telegram Desktop",
    // Shell and tool histories, which often hold typed tokens.
    ".bash_history",
    ".zsh_history",
    ".python_history",
    ".node_repl_history",
    ".psql_history",
    ".mysql_history",
];
/// Folder names denied at any depth below the home folder: the profile
/// folder of Chromium browsers on Windows (`AppData/Local/<vendor>/<browser>/User Data`),
/// and the PowerShell profile folders, which sit in `Documents` or, when
/// OneDrive backs Documents up, in `OneDrive/Documents` or a business
/// `OneDrive - <org>/Documents`.
pub(crate) const ANY_DEPTH_DIRS: &[&str] = &["User Data", "PowerShell", "WindowsPowerShell"];

/// The old app's data folder: a sibling of the current one.
pub(crate) fn legacy_data_dir(app_data_dir: &Path) -> Option<PathBuf> {
    app_data_dir.parent().map(|data_dir| data_dir.join(LEGACY_APP_DIR))
}

/// Folders in the app data folder that hold programs and models Rust runs
/// or loads: the managed ffmpeg (`bin/ffmpeg/<version>`), the upscaler and
/// the background removal and embedding models. The window never uses them.
pub(crate) const RUST_ONLY_DIRS: &[&str] = &["bin", "upscaler", "models"];

/// Every folder the window must never read or write, with what is in it:
/// the secure storage folders, the settings only Rust reads, and the
/// programs and models Rust runs.
pub(crate) fn protected_dirs(app_data_dir: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![
        app_data_dir.join(SECURE_STORAGE_DIR),
        app_data_dir.join(crate::private_settings::PRIVATE_DIR),
    ];
    dirs.extend(RUST_ONLY_DIRS.iter().map(|dir| app_data_dir.join(dir)));
    if let Some(legacy) = legacy_data_dir(app_data_dir) {
        dirs.push(legacy.join(SECURE_STORAGE_DIR));
    }
    dirs
}

/// Adds the case blind deny of `window_deny_patterns` to the fs scope of the
/// main window. Runs first in `setup`, before the page can call the fs plugin.
pub(crate) fn deny_window_access(app: &tauri::AppHandle) -> tauri::Result<()> {
    let app_data_dir = app.path().app_data_dir()?;
    let home = app.path().home_dir()?;
    let deny: Vec<serde_json::Value> = window_deny_patterns(&home, &app_data_dir)
        .into_iter()
        .map(|path| serde_json::json!({ "path": path }))
        .collect();
    app.add_capability(
        CapabilityBuilder::new(CAPABILITY_ID)
            .window(crate::security::MAIN_WINDOW_LABEL)
            .permission_scoped("fs:scope", Vec::<serde_json::Value>::new(), deny),
    )
}

/// Every fs deny pattern of the main window: the secret folders with their
/// Windows aliases, the secret folders below the home folder, the login,
/// shell start, PATH, shortcut and credential paths there, `.env` and
/// shortcut files on every drive, and on Windows the other names of any
/// folder on the drives that hold them.
pub(crate) fn window_deny_patterns(home: &Path, app_data_dir: &Path) -> Vec<String> {
    let roots = [home.to_path_buf(), app_data_dir.to_path_buf()];
    let mut patterns: Vec<String> =
        protected_dirs(app_data_dir).iter().flat_map(|dir| deny_patterns(dir)).collect();
    push_unique(&mut patterns, alias_patterns(&roots));
    push_unique(&mut patterns, home_secret_patterns(home));
    push_unique(&mut patterns, crate::protected_paths::startup_patterns(home));
    push_unique(&mut patterns, crate::protected_paths::file_name_patterns());
    let machine_start_menu = crate::protected_paths::machine_start_menu_dir();
    let mut targets = protected_dirs(app_data_dir);
    targets.extend(
        HOME_SECRET_DIRS
            .iter()
            .chain(crate::protected_paths::HOME_STARTUP_AND_LOGIN_PATHS)
            .filter(|tail| !below_any_depth_dir(tail))
            .map(|tail| crate::protected_paths::home_path(home, tail)),
    );
    targets.extend(machine_start_menu.clone());
    push_unique(&mut patterns, parent_patterns(home, &targets));
    let mut drives = vec![home, app_data_dir];
    drives.extend(machine_start_menu.as_deref());
    push_unique(&mut patterns, crate::windows_aliases::windows_alias_names(&drives));
    patterns
}

/// Exact, case blind patterns for every folder above each of `targets`, up
/// to the home folder or the root of the drive, neither included. `fs:rename`
/// checks only the two ends of a move, so without these the window could
/// move a folder that holds a protected one (the app data folder, the old
/// app's folder, `AppData/Roaming`), read or plant files below it under the
/// new name, and move it back. Only the folders themselves are denied; what
/// else is in them stays reachable through a folder the user picked. A move
/// to a name with a trailing dot or space is denied by `windows_aliases`.
pub(crate) fn parent_patterns(home: &Path, targets: &[PathBuf]) -> Vec<String> {
    let mut parents: Vec<&Path> = Vec::new();
    for target in targets {
        let mut folder = target.parent();
        while let Some(dir) = folder {
            if home.starts_with(dir) || dir.parent().is_none() {
                break;
            }
            if !parents.contains(&dir) {
                parents.push(dir);
            }
            folder = dir.parent();
        }
    }
    let mut patterns = Vec::new();
    for dir in parents {
        push_unique(&mut patterns, blind_forms(dir));
    }
    patterns
}

/// Whether `tail` (`/` separated, below the home folder) passes through an
/// `ANY_DEPTH_DIRS` folder. Such a folder is denied under any name of its
/// parents, so moving a parent exposes nothing, and its parents (such as
/// `Documents`) stay usable as picked folders.
fn below_any_depth_dir(tail: &str) -> bool {
    tail.split('/').any(|part| ANY_DEPTH_DIRS.iter().any(|name| name.eq_ignore_ascii_case(part)))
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
/// `ANY_DEPTH_DIRS` folder at any depth below it, with what is in them. An
/// existing file is canonicalized before the match, so its short name or a
/// trailing dot leads back to these patterns.
pub(crate) fn home_secret_patterns(home: &Path) -> Vec<String> {
    let mut patterns = Vec::new();
    for dir in HOME_SECRET_DIRS {
        push_unique(&mut patterns, deny_patterns(&crate::protected_paths::home_path(home, dir)));
    }
    for base in blind_forms(home) {
        for name in ANY_DEPTH_DIRS {
            let folder = format!("{base}{MAIN_SEPARATOR}**{MAIN_SEPARATOR}{}", blind(name));
            let all_inside = format!("{folder}{MAIN_SEPARATOR}**");
            push_unique(&mut patterns, [folder, all_inside]);
        }
    }
    patterns
}

/// `name`, one path component, as a glob in which every letter matches
/// either case and every other glob character matches only itself.
pub(crate) fn blind(name: &str) -> String {
    let mut pattern = String::new();
    for c in name.chars() {
        push_either_case(&mut pattern, c);
    }
    pattern
}

/// Every name Windows accepts for a folder called `name`, as case blind
/// glob patterns for one path component.
fn leaf_aliases(name: &str) -> Vec<String> {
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

/// Adds each of `more` to `patterns` unless it is there already.
pub(crate) fn push_unique(patterns: &mut Vec<String>, more: impl IntoIterator<Item = String>) {
    for pattern in more {
        if !patterns.contains(&pattern) {
            patterns.push(pattern);
        }
    }
}

/// `path` with its longest existing part canonicalized and the rest added
/// back unchanged (the folder may not exist yet).
pub(crate) fn canonical_form(path: &Path) -> Option<PathBuf> {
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
pub(crate) fn case_blind(path: &Path) -> Vec<String> {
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
#[path = "secret_folders_tests.rs"]
mod tests;
