//! Which ffmpeg is used: the custom one from the private settings or the
//! managed install, checked before it may run (`-version`, the minimum
//! version, the saved SHA-256 of a custom program), and the status the
//! window shows.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::pins::{current_pin, managed_dir};
use super::process::hide_console;
use super::{to_hex, FFMPEG_NAME, FFPROBE_NAME};
use crate::private_settings;
use crate::studio::{app_data_dir, app_folders, lock, StudioError, StudioResult};

const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
/// The recorder uses `ddagrab`, `-fps_mode` and `amix normalize`, all present from 5.1 on.
pub(super) const MIN_VERSION: (u32, u32) = (5, 1);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BinarySource {
    Managed,
    Custom,
}

impl BinarySource {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            BinarySource::Managed => "managed",
            BinarySource::Custom => "custom",
        }
    }
}

/// An ffmpeg that passed the checks and may be run.
#[derive(Clone, Debug)]
pub struct ReadyBinary {
    pub path: PathBuf,
    pub version: String,
    pub source: BinarySource,
    /// The managed ffprobe, when it is installed. Never a path from elsewhere.
    pub ffprobe: Option<PathBuf>,
}

pub(super) struct CachedBinary {
    path: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
    version: String,
    source: BinarySource,
}

pub struct FfmpegState {
    pub(super) downloading: AtomicBool,
    /// The last binary that answered `-version`, so status does not start a
    /// process on every call. A changed size or modification time drops it.
    pub(super) cache: Mutex<Option<CachedBinary>>,
    pub(super) last_error: Mutex<Option<String>>,
}

impl FfmpegState {
    pub fn new() -> Self {
        Self {
            downloading: AtomicBool::new(false),
            cache: Mutex::new(None),
            last_error: Mutex::new(None),
        }
    }
}

impl Default for FfmpegState {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

fn read_custom_path(app: &AppHandle) -> Option<PathBuf> {
    let value = private_settings::get(&app_data_dir(app).ok()?, private_settings::FFMPEG_PATH_KEY)?;
    let text = value.as_str()?.trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(PathBuf::from(text))
    }
}

/// The SHA-256 the custom program had when the user picked it.
fn read_custom_sha256(app: &AppHandle) -> Option<String> {
    let value = private_settings::get(&app_data_dir(app).ok()?, private_settings::FFMPEG_SHA256_KEY)?;
    value.as_str().map(str::to_string)
}

/// The SHA-256 of the file at `path`, as lower case hex.
fn file_sha256(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path).map_err(|_| "the file cannot be read".to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    loop {
        let read = file.read(&mut buffer).map_err(|_| "the file cannot be read".to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(to_hex(hasher.finalize().as_slice()))
}

/// `file_sha256` off the async runtime: ffmpeg is a large file.
pub(super) async fn file_sha256_blocking(path: &Path) -> Result<String, String> {
    let path = path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || file_sha256(&path))
        .await
        .map_err(|_| "the file cannot be read".to_string())?
}

/// The managed ffprobe when it is in place. It got there only through the
/// verified install below.
fn managed_ffprobe(app: &AppHandle) -> Option<PathBuf> {
    let path = managed_dir(app).ok()?.join(FFPROBE_NAME);
    let is_real_file = std::fs::symlink_metadata(&path)
        .map(|meta| meta.file_type().is_file())
        .unwrap_or(false);
    if is_real_file {
        Some(path)
    } else {
        None
    }
}

/// `7.1-essentials_build` gives (7, 1), `n6.0` gives (6, 0). Development
/// builds such as `N-112233-gabcdef` give None and are accepted.
pub(crate) fn parse_major_minor(version: &str) -> Option<(u32, u32)> {
    let mut rest = version;
    if let Some(stripped) = rest.strip_prefix('n').or_else(|| rest.strip_prefix('N')) {
        if stripped.starts_with(|c: char| c.is_ascii_digit()) {
            rest = stripped;
        }
    }
    let major_len = rest.chars().take_while(|c| c.is_ascii_digit()).count();
    if major_len == 0 || major_len > 9 {
        return None;
    }
    let major: u32 = rest[..major_len].parse().ok()?;
    let after = &rest[major_len..];
    let minor = match after.strip_prefix('.') {
        Some(tail) => {
            let len = tail.chars().take_while(|c| c.is_ascii_digit()).count();
            if len == 0 || len > 9 {
                0
            } else {
                tail[..len].parse::<u32>().unwrap_or(0)
            }
        }
        None => 0,
    };
    Some((major, minor))
}

/// Runs `<path> -version` with a 5 second limit and returns the version word.
/// The reason of a failure is a phrase that completes "... cannot be used: ".
async fn run_version(path: &Path) -> Result<String, String> {
    let mut cmd = tokio::process::Command::new(path);
    cmd.arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_remove("FFREPORT")
        .kill_on_drop(true);
    hide_console(&mut cmd);
    let output = tokio::time::timeout(VERSION_TIMEOUT, cmd.output())
        .await
        .map_err(|_| "it did not answer \"-version\" within 5 seconds".to_string())?
        .map_err(|e| format!("it could not be started ({e})"))?;
    let text = String::from_utf8_lossy(&output.stdout);
    if !text.starts_with("ffmpeg version") {
        return Err("its \"-version\" output does not start with \"ffmpeg version\"".to_string());
    }
    Ok(text
        .split_whitespace()
        .nth(2)
        .unwrap_or("unknown")
        .to_string())
}

/// Checks one candidate binary and runs `-version` on it unless the same file
/// (path, size, modification time) already passed. With `pinned_sha256`, a
/// file whose SHA-256 differs is refused before it runs.
async fn check_binary(
    state: &FfmpegState,
    path: &Path,
    source: BinarySource,
    pinned_sha256: Option<&str>,
) -> Result<(PathBuf, String), String> {
    if !path.is_absolute() {
        return Err("its path is not absolute".to_string());
    }
    // `metadata` follows links, so a link to a regular file (Homebrew, /usr/bin) passes.
    let meta = std::fs::metadata(path).map_err(|_| "the file does not exist".to_string())?;
    if !meta.is_file() {
        return Err("it is not a regular file".to_string());
    }
    if cfg!(windows) && source == BinarySource::Custom {
        // A .cmd or .bat would run through cmd.exe. Only a real program is accepted.
        let is_exe = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("exe"))
            .unwrap_or(false);
        if !is_exe {
            return Err("on Windows it must be an .exe file".to_string());
        }
    }
    let len = meta.len();
    let modified = meta.modified().ok();
    {
        let cache = lock(&state.cache);
        if let Some(cached) = cache.as_ref() {
            if cached.path == path
                && cached.len == len
                && cached.modified == modified
                && cached.source == source
            {
                return Ok((cached.path.clone(), cached.version.clone()));
            }
        }
    }
    if let Some(pinned) = pinned_sha256 {
        if !file_sha256_blocking(path).await?.eq_ignore_ascii_case(pinned) {
            return Err("the file changed after it was chosen. Choose it again in Settings".to_string());
        }
    }
    let version = run_version(path).await?;
    if let Some(found) = parse_major_minor(&version) {
        if found < MIN_VERSION {
            return Err(format!(
                "it is version {version}, and Backstage needs ffmpeg {}.{} or newer",
                MIN_VERSION.0, MIN_VERSION.1
            ));
        }
    }
    *lock(&state.cache) = Some(CachedBinary {
        path: path.to_path_buf(),
        len,
        modified,
        version: version.clone(),
        source,
    });
    Ok((path.to_path_buf(), version))
}

/// `check_binary` for the custom path, which may not be inside the app's
/// own folders: the window can write files there. A folder the user picked
/// for the window can hold it too, so after the pick it runs only while its
/// SHA-256 is the one saved then.
pub(super) async fn check_custom(
    app: &AppHandle,
    state: &FfmpegState,
    path: &Path,
    pinned_sha256: Option<&str>,
) -> Result<(PathBuf, String), String> {
    if app_folders::is_inside_app_folders(app, path) {
        return Err("it is inside Backstage's own folders".to_string());
    }
    check_binary(state, path, BinarySource::Custom, pinned_sha256).await
}

/// The binary to use, and a note for the user when the custom path was set
/// but could not be used.
async fn resolve(app: &AppHandle, state: &FfmpegState) -> (Option<ReadyBinary>, Option<String>) {
    let mut message: Option<String> = None;
    if let Some(custom) = read_custom_path(app) {
        let checked = match read_custom_sha256(app) {
            Some(pinned) => check_custom(app, state, &custom, Some(&pinned)).await,
            None => Err("its fingerprint was not saved. Choose it again in Settings".to_string()),
        };
        match checked {
            Ok((path, version)) => {
                return (
                    Some(ReadyBinary {
                        path,
                        version,
                        source: BinarySource::Custom,
                        ffprobe: managed_ffprobe(app),
                    }),
                    None,
                );
            }
            Err(reason) => {
                message = Some(format!(
                    "The ffmpeg set in Settings ({}) cannot be used: {reason}.",
                    custom.display()
                ));
            }
        }
    }
    if let Ok(dir) = managed_dir(app) {
        let managed = dir.join(FFMPEG_NAME);
        // The managed install is complete only when ffprobe is there too.
        if managed.is_file() && managed_ffprobe(app).is_some() {
            match check_binary(state, &managed, BinarySource::Managed, None).await {
                Ok((path, version)) => {
                    return (
                        Some(ReadyBinary {
                            path,
                            version,
                            source: BinarySource::Managed,
                            ffprobe: managed_ffprobe(app),
                        }),
                        message,
                    );
                }
                Err(reason) => {
                    if message.is_none() {
                        message = Some(format!("The installed ffmpeg cannot be used: {reason}."));
                    }
                }
            }
        }
    }
    (None, message)
}

pub(crate) async fn current_status(app: &AppHandle, state: &FfmpegState) -> FfmpegStatus {
    let (binary, message) = resolve(app, state).await;
    if let Some(binary) = binary {
        return FfmpegStatus {
            state: "ready",
            version: Some(binary.version),
            path: Some(binary.path.to_string_lossy().into_owned()),
            source: Some(binary.source.as_str()),
            message,
        };
    }
    if state.downloading.load(Ordering::SeqCst) {
        return FfmpegStatus {
            state: "downloading",
            version: None,
            path: None,
            source: None,
            message,
        };
    }
    match current_pin() {
        Err(reason) => FfmpegStatus {
            state: "unsupported",
            version: None,
            path: None,
            source: None,
            message: Some(match message {
                Some(note) => format!("{note} {reason}"),
                None => reason,
            }),
        },
        Ok(_) => FfmpegStatus {
            state: "missing",
            version: None,
            path: None,
            source: None,
            message: message.or_else(|| lock(&state.last_error).clone()),
        },
    }
}

/// The ffmpeg to run, or an error that tells the user to install it.
pub(crate) async fn require_ready(app: &AppHandle, state: &FfmpegState) -> StudioResult<ReadyBinary> {
    let (binary, message) = resolve(app, state).await;
    binary.ok_or_else(|| {
        StudioError::new(
            message.unwrap_or_else(|| "ffmpeg is not installed yet. Install it first.".to_string()),
        )
    })
}
