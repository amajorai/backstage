//! The asset protocol (`asset://`, `http://asset.localhost`) serves only the
//! folders `tauri.conf.json` allows, never the secret folders, and nothing
//! else in the home folder (2.0.9 allowed `**`). Files the user picks in a
//! file dialog, and each screenshot Rust saves, are added at runtime.
//!
//! Reads the real config and matches as tauri's scope does (tauri
//! `scope/fs.rs`): an existing path is canonicalized, a missing one is
//! matched as typed, deny wins, case sensitive, `*` never crosses a folder.
//! `fs_scope_tests` uses the same helpers.

use std::path::{Path, PathBuf};

use tauri::scope::fs::Pattern;

const CONFIG: &str = include_str!("../tauri.conf.json");

pub(crate) struct Scope {
    pub(crate) allow: Vec<Pattern>,
    pub(crate) deny: Vec<Pattern>,
}

/// The config's asset scope with `$APPDATA` and `$DATA` set to test folders.
pub(crate) fn scope(app_data: &Path, data: &Path) -> Scope {
    let config: serde_json::Value = serde_json::from_str(CONFIG).expect("config parses");
    let scope = &config["app"]["security"]["assetProtocol"]["scope"];
    assert_eq!(scope["requireLiteralLeadingDot"], false, "dot files must match `**`");
    let list = |key: &str| -> Vec<Pattern> {
        let entries = scope[key].as_array().unwrap_or_else(|| panic!("scope.{key} is a list"));
        entries
            .iter()
            .flat_map(|entry| {
                let raw = entry.as_str().expect("scope entry is a string");
                let path = if let Some(rest) = raw.strip_prefix("$APPDATA/") {
                    app_data.join(rest)
                } else if let Some(rest) = raw.strip_prefix("$DATA/") {
                    data.join(rest)
                } else {
                    panic!("unexpected scope entry {raw}: only app data folders belong here");
                };
                patterns(&path)
            })
            .collect()
    };
    Scope { allow: list("allow"), deny: list("deny") }
}

/// The forms tauri pushes a scope entry in (`push_pattern` in tauri
/// `scope/fs.rs`): as given, on Windows also without a `\\?\` prefix, and
/// with its nearest existing folder in canonical form. The last one is what
/// matches a served file, whose path is canonical (on Windows `\\?\C:\...`
/// with long names).
pub(crate) fn forms(path: &Path) -> Vec<PathBuf> {
    let path: PathBuf = path.components().collect();
    let mut forms = vec![path.clone()];
    #[cfg(windows)]
    if let Some(std::path::Component::Prefix(prefix)) = path.components().next() {
        if matches!(prefix.kind(), std::path::Prefix::VerbatimDisk(..)) {
            if let Some(simplified) = path.to_str().and_then(|text| text.get(4..)) {
                forms.push(PathBuf::from(simplified));
            }
        }
    }
    if let Some(canonical) = canonicalize_parent(path) {
        forms.push(canonical);
    }
    forms
}

/// A scope entry from a config or capability (not escaped), compiled in
/// every form of `forms`.
pub(crate) fn patterns(path: &Path) -> Vec<Pattern> {
    forms(path)
        .iter()
        .map(|form| Pattern::new(&form.to_string_lossy()).expect("valid glob"))
        .collect()
}

/// Tauri's `canonicalize_parent`: the canonical form of the deepest part of
/// `path` that exists, with the rest (such as `recordings/**`) put back on.
fn canonicalize_parent(mut path: PathBuf) -> Option<PathBuf> {
    let mut rest: Option<PathBuf> = None;
    loop {
        if let Ok(canonical) = path.canonicalize() {
            return Some(match rest {
                Some(rest) => canonical.join(rest),
                None => canonical,
            });
        }
        let mut last = PathBuf::from(path.iter().next_back()?);
        if !path.pop() {
            return None;
        }
        if let Some(rest) = &rest {
            last.push(rest);
        }
        rest = Some(last);
    }
}

pub(crate) fn served(scope: &Scope, path: &Path) -> bool {
    let options = glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        // The config sets `requireLiteralLeadingDot: false`, so a deny of
        // `folder/**` also covers dot files such as the old `.mk` key.
        require_literal_leading_dot: false,
    };
    let path = if path.exists() {
        std::fs::canonicalize(path).expect("canonical")
    } else {
        path.components().collect()
    };
    let hit = |list: &[Pattern]| list.iter().any(|pattern| pattern.matches_path_with(&path, options));
    !hit(&scope.deny) && hit(&scope.allow)
}

pub(crate) fn file(path: &Path) -> PathBuf {
    std::fs::create_dir_all(path.parent().expect("parent")).expect("folder");
    std::fs::write(path, b"x").expect("file");
    path.to_path_buf()
}

#[test]
fn the_asset_protocol_serves_only_recordings_preset_images_and_reference_stills() {
    let root = tempfile::tempdir().expect("temp dir");
    let home = root.path().join("home");
    let data = home.join("AppData").join("Roaming");
    let app_data = data.join("com.backstage.desktop");
    let scope = scope(&app_data, &data);

    for allowed in [
        file(&app_data.join("recordings").join("p1").join("display.mp4")),
        file(&app_data.join("recordings").join("p1").join("poster.jpg")),
        file(&app_data.join("preset-images").join("x.png")),
        file(&app_data.join("references").join("r1").join("frames").join("f_00000000.jpg")),
    ] {
        assert!(served(&scope, &allowed), "{}", allowed.display());
    }
    for refused in [
        file(&home.join(".ssh").join("id_rsa")),
        file(&home.join("Documents").join("notes.txt")),
        file(&app_data.join("settings.json")),
        file(&app_data.join("secure_storage").join("master.key")),
        file(&app_data.join("secure_storage").join("token.enc")),
        file(&data.join("pub.youtube.desktop").join("secure_storage").join(".mk")),
        file(&data.join("pub.youtube.desktop").join("settings.json")),
        app_data.join("SECURE_STORAGE").join("new.enc"),
        app_data.join("Secure_Storage").join("token.enc"),
    ] {
        assert!(!served(&scope, &refused), "{}", refused.display());
    }
}

#[test]
fn the_secret_folder_stays_refused_even_when_a_file_in_it_is_allowed() {
    let root = tempfile::tempdir().expect("temp dir");
    let data = root.path().join("Roaming");
    let app_data = data.join("com.backstage.desktop");
    let key = file(&app_data.join("secure_storage").join("master.key"));
    let recased = app_data.join("SeCuRe_StOrAgE").join("master.key");
    let old_key = file(&data.join("pub.youtube.desktop").join("secure_storage").join(".mk"));
    let mut scope = scope(&app_data, &data);
    scope.allow.extend(patterns(&old_key));
    // As a file dialog pick or `allow_file` would add it at runtime.
    scope.allow.extend(patterns(&key));
    scope.allow.extend(patterns(&recased));

    assert!(!served(&scope, &key));
    assert!(!served(&scope, &recased));
    assert!(!served(&scope, &old_key));
}

#[test]
fn the_page_may_load_only_listed_hosts() {
    let config: serde_json::Value = serde_json::from_str(CONFIG).expect("config parses");
    let csp = &config["app"]["security"]["csp"];
    assert_eq!(csp["default-src"], "'self'");
    assert_eq!(csp["object-src"], "'none'");
    for directive in ["img-src", "media-src"] {
        let sources = csp[directive].as_str().expect("directive is set");
        for source in ["'self'", "asset:", "http://asset.localhost", "blob:", "data:"] {
            assert!(sources.split(' ').any(|s| s == source), "{directive} lacks {source}");
        }
    }
    for (directive, sources) in csp.as_object().expect("csp is an object") {
        let sources = sources.as_str().expect("directive is a string");
        for source in sources.split(' ') {
            assert!(
                !matches!(source, "*" | "http:" | "https:" | "'unsafe-eval'"),
                "{directive} allows {source}"
            );
        }
        if directive != "style-src" {
            assert!(!sources.contains("'unsafe-inline'"), "{directive} allows inline code");
        }
    }
}
