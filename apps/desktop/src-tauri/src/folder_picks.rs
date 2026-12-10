//! Folder picks: Rust opens the folder dialog for the page (`pick_folder`)
//! and refuses a folder too broad to open to it.
//!
//! A picked folder goes into the fs scope (what is directly in it) and the
//! asset protocol scope (everything below it), as the dialog plugin's own
//! `open` did. What the page must never reach is a deny list on top
//! (`secret_folders`, `protected_paths`), and a list cannot name every file
//! that runs code or holds a login. A pick of the home folder, of the folders
//! that hold every app's settings and programs (`AppData`, `~/Library`,
//! `~/.config`), or of a whole drive or volume would open whatever the list
//! misses for the rest of the run. Such a pick is refused: the user is told
//! plainly to pick a narrower folder, and the dialog opens again in the
//! refused folder. A folder the deny list covers is refused the same way.
//!
//! The page has no other way to pick a folder: `plugin_guard::dialog_check`
//! refuses the dialog plugin's `open` for folders. File picks and save
//! dialogs open one file each and stay with the plugin.

use std::path::{Component, Path, PathBuf, Prefix};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::protected_paths::home_path;

/// Folders below the home folder, `/` separated, that hold the settings and
/// programs of every app. Refused as picks, like the home folder.
pub(crate) const BROAD_HOME_FOLDERS: &[&str] = &[
    "AppData",
    "AppData/Roaming",
    "AppData/Local",
    "AppData/LocalLow",
    "Library",
    "Library/Application Support",
    ".config",
    ".local",
    ".local/share",
];

/// Where macOS and Linux mount drives, `/` separated below the root, `*`
/// standing for any one name: these folders and each drive in them are
/// refused like a drive letter on Windows.
const MOUNT_FOLDERS: &[&str] = &[
    "Volumes",
    "Volumes/*",
    "System/Volumes",
    "System/Volumes/*",
    "mnt",
    "mnt/*",
    "media",
    "media/*",
    "media/*/*",
    "run/media",
    "run/media/*",
    "run/media/*/*",
];

/// The title of the message that refuses a pick.
const REFUSAL_TITLE: &str = "Pick a narrower folder";
/// Why a folder on the deny list is refused.
const PROTECTED_REFUSAL: &str =
    "Backstage keeps out of that folder because it holds logins, settings or programs. Pick another folder.";

/// Why a picked folder is too broad.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TooBroad {
    /// A drive, share or volume root, or a folder that holds mounted drives.
    Drive,
    /// The home folder, or a folder that holds it (`C:\Users`, `/home`, `/`).
    Home,
    /// A folder that holds every app's settings and programs, or one above it.
    AppSettings,
}

impl TooBroad {
    /// What the user is told.
    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::Drive => "That is a whole drive. Pick a project folder on it, not the whole drive.",
            Self::Home => "Pick a project folder, not your whole home folder.",
            Self::AppSettings => {
                "That folder holds the settings and programs of all your apps. Pick a project folder instead."
            }
        }
    }
}

/// Why `folder` is too broad to open to the page, or `None` when it may be
/// opened. `home` is the home folder; `settings_roots` are the folders that
/// hold every app's data (tauri's data, local data and config folders), each
/// refused with every folder above it. Paths are compared as given and with
/// links resolved, in any letter case on Windows and macOS.
pub(crate) fn too_broad(home: &Path, settings_roots: &[PathBuf], folder: &Path) -> Option<TooBroad> {
    let picked = forms(folder);
    if picked.iter().any(|form| form.names.is_empty() || form.is_mount_folder()) {
        return Some(TooBroad::Drive);
    }
    let holds = |inner: &[Folder]| picked.iter().any(|form| inner.iter().any(|inner| inner.is_within(form)));
    if holds(&forms(home)) {
        return Some(TooBroad::Home);
    }
    let settings: Vec<Folder> = settings_roots
        .iter()
        .flat_map(|root| forms(root))
        .chain(BROAD_HOME_FOLDERS.iter().flat_map(|tail| forms(&home_path(home, tail))))
        .collect();
    if holds(&settings) {
        return Some(TooBroad::AppSettings);
    }
    None
}

/// A path as comparable parts: the drive or share in one spelling, then each
/// folder name, folded as the platform's disks compare names.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Folder {
    prefix: Option<String>,
    names: Vec<String>,
}

impl Folder {
    fn of(path: &Path) -> Self {
        let mut prefix = None;
        let mut names = Vec::new();
        for component in path.components() {
            match component {
                Component::Prefix(raw) => prefix = Some(prefix_key(raw.kind())),
                Component::RootDir | Component::CurDir => {}
                Component::ParentDir => {
                    names.pop();
                }
                Component::Normal(name) => names.push(fold(&name.to_string_lossy())),
            }
        }
        Self { prefix, names }
    }

    /// Whether `self` is `outer` or below it.
    fn is_within(&self, outer: &Folder) -> bool {
        self.prefix == outer.prefix && self.names.starts_with(&outer.names)
    }

    /// Whether this is a folder macOS or Linux mounts drives in, or a drive
    /// mounted there (`MOUNT_FOLDERS`).
    fn is_mount_folder(&self) -> bool {
        self.prefix.is_none()
            && MOUNT_FOLDERS.iter().any(|pattern| {
                let parts: Vec<&str> = pattern.split('/').collect();
                parts.len() == self.names.len()
                    && parts.iter().zip(&self.names).all(|(part, name)| *part == "*" || fold(part) == *name)
            })
    }
}

/// `path` as given and with its links resolved, when they differ.
fn forms(path: &Path) -> Vec<Folder> {
    let mut forms = vec![Folder::of(path)];
    if let Ok(canonical) = path.canonicalize() {
        let resolved = Folder::of(&canonical);
        if !forms.contains(&resolved) {
            forms.push(resolved);
        }
    }
    forms
}

/// A folder name as the disk compares it: on Windows without the trailing
/// dots and spaces the OS drops, and in lower case on Windows and macOS.
fn fold(name: &str) -> String {
    let name = if cfg!(windows) { name.trim_end_matches(['.', ' ']) } else { name };
    if cfg!(any(windows, target_os = "macos")) {
        name.to_lowercase()
    } else {
        name.to_string()
    }
}

/// A Windows prefix in one spelling: `C:` and `\\?\C:` alike, a share and
/// its verbatim form alike, all in lower case.
fn prefix_key(kind: Prefix<'_>) -> String {
    match kind {
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => format!("{}:", letter.to_ascii_lowercase() as char),
        Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => {
            format!(r"\\{}\{}", server.to_string_lossy(), share.to_string_lossy()).to_lowercase()
        }
        Prefix::Verbatim(name) | Prefix::DeviceNS(name) => name.to_string_lossy().to_lowercase(),
    }
}

/// Opens a folder dialog for the page and returns the folder the user
/// picked, `None` when the dialog was closed. A folder too broad to open to
/// the page (`too_broad`), or one the window is denied, is refused with a
/// message and the dialog opens again. The folder is then added to the fs
/// scope (what is directly in it) and the asset protocol scope (everything
/// below it), as the dialog plugin did.
#[tauri::command]
pub async fn pick_folder(window: tauri::Window, title: Option<String>, default_path: Option<String>) -> Result<Option<String>, String> {
    let app = window.app_handle().clone();
    let home = app.path().home_dir().map_err(|e| format!("Cannot find the home folder: {e}"))?;
    let app_data_dir = app.path().app_data_dir().map_err(|e| format!("Cannot find the app data folder: {e}"))?;
    let settings_roots: Vec<PathBuf> = [app.path().data_dir(), app.path().local_data_dir(), app.path().config_dir()]
        .into_iter()
        .filter_map(Result::ok)
        .collect();
    let mut start = default_path.filter(|path| !path.is_empty()).map(PathBuf::from);
    loop {
        let dialog = app.dialog().file();
        // As the dialog plugin's `open`: a parent window on Windows and macOS.
        #[cfg(any(windows, target_os = "macos"))]
        let dialog = dialog.set_parent(&window);
        let dialog = match &title {
            Some(title) => dialog.set_title(title.clone()),
            None => dialog,
        };
        let dialog = match &start {
            Some(start) => dialog.set_directory(start),
            None => dialog,
        };
        // As the dialog plugin's `open`: the blocking call, which runs the
        // dialog on the main thread. The builder holds a window handle that
        // cannot move to another thread.
        let Some(picked) = dialog.blocking_pick_folder() else {
            return Ok(None);
        };
        let folder = picked.simplified().into_path().map_err(|_| "That folder is not on this computer.".to_string())?;
        let refusal = too_broad(&home, &settings_roots, &folder).map(TooBroad::message).or_else(|| {
            crate::protected_paths::denied_to_window(&home, &app_data_dir, &folder).then_some(PROTECTED_REFUSAL)
        });
        let Some(refusal) = refusal else {
            allow(&app, &folder)?;
            return Ok(Some(folder.to_string_lossy().into_owned()));
        };
        let message = app.dialog().message(refusal).title(REFUSAL_TITLE).kind(MessageDialogKind::Warning);
        #[cfg(any(windows, target_os = "macos"))]
        let message = message.parent(&window);
        message.blocking_show();
        start = Some(folder);
    }
}

/// Adds a picked folder to the scopes as the dialog plugin's `open` did:
/// `allow_directory(folder, false)` on the fs scope and
/// `allow_directory(folder, true)` on the asset protocol scope.
fn allow(app: &AppHandle, folder: &Path) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    if let Some(scope) = app.try_fs_scope() {
        scope.allow_directory(folder, false).map_err(|e| e.to_string())?;
    }
    app.asset_protocol_scope().allow_directory(folder, true).map_err(|e| e.to_string())
}
