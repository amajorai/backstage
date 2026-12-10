//! Tests for `secret_folders`.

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
