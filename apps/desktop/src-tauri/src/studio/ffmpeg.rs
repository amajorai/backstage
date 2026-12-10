//! ffmpeg: where the binary comes from, how it is checked, how it is started.
//!
//! Two sources and no other:
//! - "managed": `<app_data>/bin/ffmpeg/<version>/ffmpeg(.exe)` and
//!   `ffprobe(.exe)`, downloaded by `studio_ffmpeg_install` from the pinned
//!   URLs and checked against the pinned SHA-256 before they are unpacked or
//!   made executable.
//! - "custom": the program the user picked in the Rust file dialog of
//!   `studio_ffmpeg_choose_custom`, kept in the settings only Rust reads
//!   (`private_settings`).
//!
//! A system ffmpeg on PATH is never looked up or run. ffprobe is only ever
//! run from the managed folder; with a custom ffmpeg and no managed install,
//! media is probed by reading `ffmpeg -i` output (see `media.rs`).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

use super::{app_data_dir, lock, uuid_v4, StudioError, StudioResult, StudioState};
use crate::private_settings;

pub const FFMPEG_PROGRESS_EVENT: &str = "studio-ffmpeg-progress";


/// Largest download that is accepted, whatever the pin table says.
const MAX_DOWNLOAD_BYTES: u64 = 300 * 1024 * 1024;
/// Largest unpacked executable that is accepted.
const MAX_BINARY_BYTES: u64 = 400 * 1024 * 1024;
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
/// The recorder uses `ddagrab`, `-fps_mode` and `amix normalize`, all present from 5.1 on.
const MIN_VERSION: (u32, u32) = (5, 1);
const TEMP_PREFIX: &str = "download-";

#[cfg(target_os = "windows")]
const FFMPEG_NAME: &str = "ffmpeg.exe";
#[cfg(not(target_os = "windows"))]
const FFMPEG_NAME: &str = "ffmpeg";

#[cfg(target_os = "windows")]
const FFPROBE_NAME: &str = "ffprobe.exe";
#[cfg(not(target_os = "windows"))]
const FFPROBE_NAME: &str = "ffprobe";

// ---------------------------------------------------------------------------
// Pin table
// ---------------------------------------------------------------------------
//
// Source, sizes and hashes are the orchestrator's, from
// `backstage-studio-scratch/findings/ffmpeg-verify.md` (28 Nov 2026): release
// b6.1.1 of eugeneware/ffmpeg-static, ffmpeg 6.1.1. Each asset is ONE
// gzip-compressed executable. Only the Windows pair was executed there; the
// macOS and Linux files are hashed but not run yet.

/// Version of the managed build. It is also the folder name under
/// `<app_data>/bin/ffmpeg/`, so it may hold only letters, digits, `.`, `-`, `_`.
pub const FFMPEG_PIN_VERSION: &str = "6.1.1";

/// Every asset URL is this prefix plus the asset name. HTTPS only.
const PIN_BASE_URL: &str = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/";

pub struct PinnedAsset {
    /// File name of the release asset (`<program>-<platform>.gz`).
    pub asset: &'static str,
    /// Size of the downloaded `.gz` in bytes.
    pub bytes: u64,
    /// SHA-256 of the downloaded `.gz`, 64 hex digits.
    pub sha256: &'static str,
}

pub struct FfmpegPin {
    pub target: &'static str,
    pub ffmpeg: PinnedAsset,
    pub ffprobe: PinnedAsset,
}

const FFMPEG_PINS: &[FfmpegPin] = &[
    FfmpegPin {
        target: "windows-x86_64",
        ffmpeg: PinnedAsset {
            asset: "ffmpeg-win32-x64.gz",
            bytes: 29_581_307,
            sha256: "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77",
        },
        ffprobe: PinnedAsset {
            asset: "ffprobe-win32-x64.gz",
            bytes: 29_521_644,
            sha256: "f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d",
        },
    },
    FfmpegPin {
        target: "macos-aarch64",
        ffmpeg: PinnedAsset {
            asset: "ffmpeg-darwin-arm64.gz",
            bytes: 19_246_198,
            sha256: "8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa",
        },
        ffprobe: PinnedAsset {
            asset: "ffprobe-darwin-arm64.gz",
            bytes: 19_207_077,
            sha256: "d986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be",
        },
    },
    FfmpegPin {
        target: "macos-x86_64",
        ffmpeg: PinnedAsset {
            asset: "ffmpeg-darwin-x64.gz",
            bytes: 25_296_431,
            sha256: "929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106",
        },
        ffprobe: PinnedAsset {
            asset: "ffprobe-darwin-x64.gz",
            bytes: 25_239_438,
            sha256: "d4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186",
        },
    },
    FfmpegPin {
        target: "linux-x86_64",
        ffmpeg: PinnedAsset {
            asset: "ffmpeg-linux-x64.gz",
            bytes: 29_354_986,
            sha256: "bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa",
        },
        ffprobe: PinnedAsset {
            asset: "ffprobe-linux-x64.gz",
            bytes: 29_276_839,
            sha256: "25d9b6ccb05e3d9de9e04e31e2506d8dd7f9f0418981965ac6df12e8d3afd067",
        },
    },
    FfmpegPin {
        target: "linux-aarch64",
        ffmpeg: PinnedAsset {
            asset: "ffmpeg-linux-arm64.gz",
            bytes: 25_568_691,
            sha256: "754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0",
        },
        ffprobe: PinnedAsset {
            asset: "ffprobe-linux-arm64.gz",
            bytes: 25_493_573,
            sha256: "2ab6aba60ee84412dff9188720703376cb4e7aaf7e0b5e43aa8249f2acae5bf8",
        },
    },
];

fn current_target() -> Option<&'static str> {
    if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        Some("windows-x86_64")
    } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("macos-aarch64")
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        Some("macos-x86_64")
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some("linux-x86_64")
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        Some("linux-aarch64")
    } else {
        None
    }
}

fn pin_version_is_valid() -> bool {
    let version = FFMPEG_PIN_VERSION;
    !version.is_empty()
        && version.len() <= 40
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
}

fn asset_is_valid(asset: &PinnedAsset) -> bool {
    let name_ok = !asset.asset.is_empty()
        && asset.asset.ends_with(".gz")
        && asset
            .asset
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
    let hash_ok = asset.sha256.len() == 64 && asset.sha256.chars().all(|c| c.is_ascii_hexdigit());
    name_ok && hash_ok && asset.bytes > 0 && asset.bytes <= MAX_DOWNLOAD_BYTES
}

/// The pin of this platform, or the sentence to show while there is none.
/// A row with an empty or malformed field counts as no pin: install then
/// answers "unsupported" and nothing is downloaded.
fn current_pin() -> Result<&'static FfmpegPin, String> {
    let no_build = "Backstage has no ffmpeg download for this kind of computer yet. \
                    You can point Backstage to an ffmpeg you already have in Settings.";
    let target = current_target().ok_or_else(|| no_build.to_string())?;
    let pin = FFMPEG_PINS
        .iter()
        .find(|pin| pin.target == target)
        .ok_or_else(|| no_build.to_string())?;
    if !pin_version_is_valid()
        || !PIN_BASE_URL.starts_with("https://")
        || !asset_is_valid(&pin.ffmpeg)
        || !asset_is_valid(&pin.ffprobe)
    {
        return Err(no_build.to_string());
    }
    Ok(pin)
}

fn managed_dir(app: &AppHandle) -> StudioResult<PathBuf> {
    if !pin_version_is_valid() {
        return Err(StudioError::new("No ffmpeg version is pinned in this build."));
    }
    Ok(app_data_dir(app)?
        .join("bin")
        .join("ffmpeg")
        .join(FFMPEG_PIN_VERSION))
}

// ---------------------------------------------------------------------------
// State and status
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BinarySource {
    Managed,
    Custom,
}

impl BinarySource {
    fn as_str(self) -> &'static str {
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

struct CachedBinary {
    path: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
    version: String,
    source: BinarySource,
}

pub struct FfmpegState {
    downloading: AtomicBool,
    /// The last binary that answered `-version`, so status does not start a
    /// process on every call. A changed size or modification time drops it.
    cache: Mutex<Option<CachedBinary>>,
    last_error: Mutex<Option<String>>,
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

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FfmpegProgress {
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    stage: &'static str,
}

fn emit_progress(app: &AppHandle, downloaded_bytes: u64, total_bytes: Option<u64>, stage: &'static str) {
    let _ = app.emit(
        FFMPEG_PROGRESS_EVENT,
        FfmpegProgress {
            downloaded_bytes,
            total_bytes,
            stage,
        },
    );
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
async fn file_sha256_blocking(path: &Path) -> Result<String, String> {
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

pub(crate) fn hide_console(cmd: &mut tokio::process::Command) {
    // On Windows a console program started from a GUI app opens a console
    // window. CREATE_NO_WINDOW prevents that and leaves the pipes alone.
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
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

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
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
async fn check_custom(
    app: &AppHandle,
    state: &FfmpegState,
    path: &Path,
    pinned_sha256: Option<&str>,
) -> Result<(PathBuf, String), String> {
    if super::app_folders::is_inside_app_folders(app, path) {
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

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_ffmpeg_status(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<FfmpegStatus> {
    Ok(current_status(&app, &state.ffmpeg).await)
}

/// Resets the "downloading" flag on every way out of the install command.
struct DownloadFlag<'a>(&'a AtomicBool);

impl Drop for DownloadFlag<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn studio_ffmpeg_install(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<FfmpegStatus> {
    let ffmpeg = &state.ffmpeg;
    let pin = match current_pin() {
        Ok(pin) => pin,
        Err(reason) => {
            return Ok(FfmpegStatus {
                state: "unsupported",
                version: None,
                path: None,
                source: None,
                message: Some(reason),
            });
        }
    };
    let dir = managed_dir(&app)?;
    if ffmpeg
        .downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(StudioError::new("ffmpeg is already being downloaded."));
    }
    let flag = DownloadFlag(&ffmpeg.downloading);
    *lock(&ffmpeg.last_error) = None;
    let result = install_assets(&app, pin, &dir).await;
    if let Err(error) = &result {
        *lock(&ffmpeg.last_error) = Some(error.0.clone());
    }
    result?;
    *lock(&ffmpeg.cache) = None;
    drop(flag);
    let status = current_status(&app, ffmpeg).await;
    if status.state != "ready" {
        return Err(StudioError::new(status.message.unwrap_or_else(|| {
            "ffmpeg was downloaded but could not be started.".to_string()
        })));
    }
    Ok(status)
}

/// Lets the user pick an ffmpeg program they already have, in a file dialog
/// Rust opens, so the page never names the program Rust runs. `None` when
/// the user closed the dialog.
///
/// The dialog is the Rust one: unlike the dialog command, it does not add
/// the file to the window's fs scope.
#[tauri::command]
pub async fn studio_ffmpeg_choose_custom(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<Option<FfmpegStatus>> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app.dialog().file().set_title("Choose your ffmpeg program");
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|e| StudioError::new(format!("The file dialog could not open: {e}")))?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let candidate = picked
        .into_path()
        .map_err(|_| StudioError::new("That file is not on this computer."))?;
    let ffmpeg = &state.ffmpeg;
    // The file is checked and run once BEFORE the setting is written, so a
    // path that is not ffmpeg never reaches the settings.
    // The hash is taken first, so the file that is checked and run is the
    // one whose fingerprint is saved, or the next check refuses it.
    let unusable = |reason: String| {
        StudioError::new(format!("\"{}\" cannot be used as ffmpeg: {reason}.", candidate.display()))
    };
    let sha256 = file_sha256_blocking(&candidate).await.map_err(unusable)?;
    check_custom(&app, ffmpeg, &candidate, Some(&sha256)).await.map_err(unusable)?;
    let text = candidate.to_string_lossy().into_owned();
    private_settings::update(&app_data_dir(&app)?, |values| {
        values.insert(private_settings::FFMPEG_PATH_KEY.to_string(), serde_json::Value::String(text));
        values.insert(private_settings::FFMPEG_SHA256_KEY.to_string(), serde_json::Value::String(sha256));
    })
    .map_err(|e| StudioError::new(format!("Cannot save the settings: {e}")))?;
    Ok(Some(current_status(&app, ffmpeg).await))
}

// ---------------------------------------------------------------------------
// Download, verify, unpack
// ---------------------------------------------------------------------------

/// Deletes the listed files when dropped, so no failed step leaves a
/// half-downloaded or unverified file behind.
struct TempFiles(Vec<PathBuf>);

impl Drop for TempFiles {
    fn drop(&mut self) {
        for path in &self.0 {
            if path.exists() {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

fn remove_stale_temp_files(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with(TEMP_PREFIX) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Downloads, verifies and unpacks the pinned ffmpeg and ffprobe. A program
/// that is already in place is skipped: it got there only after its download
/// matched the pinned hash.
async fn install_assets(app: &AppHandle, pin: &'static FfmpegPin, dir: &Path) -> StudioResult<()> {
    std::fs::create_dir_all(dir)
        .map_err(|e| StudioError::new(format!("Cannot create the ffmpeg folder: {e}")))?;
    remove_stale_temp_files(dir);

    let wanted: Vec<(&'static PinnedAsset, PathBuf)> = [
        (&pin.ffmpeg, dir.join(FFMPEG_NAME)),
        (&pin.ffprobe, dir.join(FFPROBE_NAME)),
    ]
    .into_iter()
    .filter(|(_, path)| !path.is_file())
    .collect();
    if wanted.is_empty() {
        return Ok(());
    }
    let total: u64 = wanted.iter().map(|(asset, _)| asset.bytes).sum();

    // HTTPS only (rustls). A redirect may change the host (release hosts do
    // that) but never the scheme.
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.url().scheme() != "https" {
                attempt.error("redirect to a URL that is not https")
            } else if attempt.previous().len() >= 5 {
                attempt.error("too many redirects")
            } else {
                attempt.follow()
            }
        }))
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| StudioError::new(format!("Cannot start the download: {e}")))?;

    let mut done_before: u64 = 0;
    for (asset, final_path) in &wanted {
        let asset: &'static PinnedAsset = *asset;
        download_asset(app, &client, asset, dir, final_path, done_before, total).await?;
        done_before += asset.bytes;
    }
    Ok(())
}

async fn download_asset(
    app: &AppHandle,
    client: &reqwest::Client,
    asset: &'static PinnedAsset,
    dir: &Path,
    final_path: &Path,
    done_before: u64,
    total: u64,
) -> StudioResult<()> {
    let token_full = uuid_v4();
    let token = &token_full[..8];
    // Both temp files sit in the target folder, so the last rename is atomic.
    let archive_path = dir.join(format!("{TEMP_PREFIX}{token}.part"));
    let binary_tmp = dir.join(format!("{TEMP_PREFIX}{token}.bin"));
    let _cleanup = TempFiles(vec![archive_path.clone(), binary_tmp.clone()]);

    let url = format!("{PIN_BASE_URL}{}", asset.asset);
    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| StudioError::new(format!("The ffmpeg download failed: {e}")))?;
    if !response.status().is_success() {
        return Err(StudioError::new(format!(
            "The ffmpeg download failed: HTTP {}",
            response.status()
        )));
    }
    if response.url().scheme() != "https" {
        return Err(StudioError::new("The ffmpeg download left https and was stopped."));
    }
    if response
        .content_length()
        .map(|length| length != asset.bytes)
        .unwrap_or(false)
    {
        return Err(StudioError::new(
            "The ffmpeg download does not have the pinned size and was refused.",
        ));
    }

    let mut file = std::fs::File::create(&archive_path)
        .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    emit_progress(app, done_before, Some(total), "download");
    let mut last_emit = Instant::now();
    loop {
        let next = tokio::time::timeout(Duration::from_secs(60), response.chunk())
            .await
            .map_err(|_| StudioError::new("The ffmpeg download stalled for 60 seconds and was stopped."))?
            .map_err(|e| StudioError::new(format!("The ffmpeg download failed: {e}")))?;
        let Some(chunk) = next else {
            break;
        };
        downloaded += chunk.len() as u64;
        // The size limit: never more than the pinned size (itself at most 300 MB).
        if downloaded > asset.bytes || downloaded > MAX_DOWNLOAD_BYTES {
            return Err(StudioError::new(
                "The ffmpeg download is larger than its pinned size and was stopped.",
            ));
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
        if last_emit.elapsed() >= Duration::from_millis(200) {
            emit_progress(app, done_before + downloaded, Some(total), "download");
            last_emit = Instant::now();
        }
    }
    file.sync_all()
        .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
    drop(file);
    emit_progress(app, done_before + downloaded, Some(total), "download");

    // Verify BEFORE anything is unpacked or made executable.
    emit_progress(app, done_before + downloaded, Some(total), "verify");
    let actual = to_hex(hasher.finalize().as_slice());
    if downloaded != asset.bytes || !actual.eq_ignore_ascii_case(asset.sha256) {
        // `_cleanup` deletes the file.
        return Err(StudioError::new(format!(
            "The downloaded {} did not match the pinned SHA-256 and was deleted. Expected {}, got {actual}.",
            asset.asset, asset.sha256
        )));
    }

    emit_progress(app, done_before + downloaded, Some(total), "extract");
    let archive_for_task = archive_path.clone();
    let binary_for_task = binary_tmp.clone();
    let final_for_task = final_path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        unpack_and_place(&archive_for_task, &binary_for_task, &final_for_task)
    })
    .await
    .map_err(|e| StudioError::new(format!("Unpacking ffmpeg failed: {e}")))??;
    Ok(())
}

/// Runs on a blocking thread, after the SHA-256 of the download matched.
/// The download is one gzip-compressed executable: its bytes are inflated
/// into `binary_tmp`, a path built by this module (a gzip stream carries no
/// path that is used), made executable on unix, and renamed into place.
fn unpack_and_place(archive_path: &Path, binary_tmp: &Path, final_path: &Path) -> StudioResult<()> {
    {
        let input = std::io::BufReader::new(std::fs::File::open(archive_path)?);
        let decoder = flate2::read::GzDecoder::new(input);
        let mut out = std::fs::File::create(binary_tmp)?;
        let mut limited = decoder.take(MAX_BINARY_BYTES + 1);
        let copied = std::io::copy(&mut limited, &mut out)
            .map_err(|e| StudioError::new(format!("The ffmpeg download cannot be unpacked: {e}")))?;
        if copied == 0 || copied > MAX_BINARY_BYTES {
            return Err(StudioError::new(
                "The unpacked ffmpeg is empty or larger than 400 MB and was refused.",
            ));
        }
        out.sync_all()?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(binary_tmp, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(binary_tmp, final_path).map_err(|e| {
        StudioError::new(format!(
            "Cannot put ffmpeg in place (is an older one still running?): {e}"
        ))
    })?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Starting ffmpeg
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StdinMode {
    /// A pipe that carries the `q` key to stop a recording. No `-nostdin`.
    Keys,
    /// A pipe that carries input data (`-i pipe:0`). Key handling is off.
    Data,
    /// No stdin at all.
    Closed,
}

fn tool_command(program: &Path) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(program);
    cmd.stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // FFREPORT would make ffmpeg write a log file into its working folder.
        .env_remove("FFREPORT")
        .kill_on_drop(true);
    hide_console(&mut cmd);
    cmd
}

/// Builds an ffmpeg command: `-hide_banner`, `-nostdin` unless stdin carries
/// keys, piped stdout and stderr, no console window on Windows, and the
/// child is killed when its handle is dropped. `ffmpeg` must be the path of
/// a `ReadyBinary`. Arguments are added by the caller one by one; nothing
/// ever goes through a shell.
pub(crate) fn ffmpeg_command(ffmpeg: &Path, stdin: StdinMode) -> tokio::process::Command {
    let mut cmd = tool_command(ffmpeg);
    cmd.arg("-hide_banner");
    match stdin {
        StdinMode::Keys => {
            cmd.stdin(Stdio::piped());
        }
        StdinMode::Data => {
            cmd.arg("-nostdin");
            cmd.stdin(Stdio::piped());
        }
        StdinMode::Closed => {
            cmd.arg("-nostdin");
            cmd.stdin(Stdio::null());
        }
    }
    cmd
}

/// Builds an ffprobe command with the same process settings and no stdin.
/// `ffprobe` must be `ReadyBinary.ffprobe`.
pub(crate) fn ffprobe_command(ffprobe: &Path) -> tokio::process::Command {
    let mut cmd = tool_command(ffprobe);
    cmd.arg("-hide_banner");
    cmd.stdin(Stdio::null());
    cmd
}

pub(crate) struct Finished {
    pub success: bool,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

/// Runs a command to its end and collects its output. On a timeout the child
/// is killed (the future that owns it is dropped, `kill_on_drop`).
pub(crate) async fn run_to_end(
    mut cmd: tokio::process::Command,
    limit: Duration,
) -> StudioResult<Finished> {
    let output = tokio::time::timeout(limit, cmd.output())
        .await
        .map_err(|_| StudioError::new("ffmpeg did not finish in time and was stopped."))?
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    Ok(Finished {
        success: output.status.success(),
        stdout: output.stdout,
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Reads lines from a child pipe without failing on bytes that are not
/// UTF-8 (a failed read would stop draining the pipe and block ffmpeg).
pub(crate) async fn read_lines_lossy<R, F>(reader: R, mut on_line: F)
where
    R: AsyncRead + Unpin,
    F: FnMut(&str),
{
    let mut reader = BufReader::new(reader);
    let mut buffer: Vec<u8> = Vec::with_capacity(256);
    loop {
        buffer.clear();
        match reader.read_until(b'\n', &mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buffer);
                on_line(line.trim_end());
            }
        }
    }
}

/// The last few kilobytes of a child's stderr, for error messages.
#[derive(Clone, Default)]
pub(crate) struct StderrTail(Arc<Mutex<String>>);

impl StderrTail {
    pub(crate) fn push_line(&self, line: &str) {
        let mut text = lock(&self.0);
        text.push_str(line);
        text.push('\n');
        if text.len() > 8192 {
            let mut cut = text.len() - 6144;
            while cut < text.len() && !text.is_char_boundary(cut) {
                cut += 1;
            }
            text.drain(..cut);
        }
    }

    pub(crate) fn last(&self, lines: usize) -> String {
        let text = lock(&self.0);
        super::last_lines(text.as_str(), lines)
    }
}

/// Starts a task that drains a child's stderr into `tail` until the pipe closes.
pub(crate) fn drain_stderr<R>(reader: R, tail: StderrTail)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tauri::async_runtime::spawn(async move {
        read_lines_lossy(reader, |line| tail.push_line(line)).await;
    });
}

/// One block of ffmpeg's `-progress` output (it ends with a `progress=` line).
#[derive(Clone, Debug, Default)]
pub(crate) struct ProgressBlock {
    pub frame: u64,
    /// Timestamp of the last written packet in microseconds. None while ffmpeg prints `N/A`.
    pub out_time_us: Option<i64>,
    pub drop_frames: u64,
    pub dup_frames: u64,
    /// True for the last block (`progress=end`).
    pub end: bool,
}

#[derive(Default)]
pub(crate) struct ProgressParser {
    current: ProgressBlock,
}

impl ProgressParser {
    /// Feeds one `key=value` line. Returns the block when the line closes one.
    pub(crate) fn feed(&mut self, line: &str) -> Option<ProgressBlock> {
        let (key, value) = line.trim().split_once('=')?;
        let value = value.trim();
        match key.trim() {
            "frame" => {
                if let Ok(frame) = value.parse::<u64>() {
                    self.current.frame = frame;
                }
            }
            "out_time_us" => {
                self.current.out_time_us = value.parse::<i64>().ok();
            }
            "drop_frames" => {
                if let Ok(count) = value.parse::<u64>() {
                    self.current.drop_frames = count;
                }
            }
            "dup_frames" => {
                if let Ok(count) = value.parse::<u64>() {
                    self.current.dup_frames = count;
                }
            }
            "progress" => {
                self.current.end = value == "end";
                return Some(self.current.clone());
            }
            _ => {}
        }
        None
    }
}

// ---------------------------------------------------------------------------
// Windows: tie ffmpeg children to the life of this process
// ---------------------------------------------------------------------------

/// Puts a started ffmpeg into a job object that Windows closes when Backstage
/// ends for any reason, a crash included, so no ffmpeg keeps capturing the
/// screen after the app is gone. A no-op on other systems, where the exit
/// hook and `kill_on_drop` do that work.
pub(crate) fn adopt_child(child: &tokio::process::Child) {
    #[cfg(windows)]
    {
        if let Some(handle) = child.raw_handle() {
            job_object::assign(handle as isize);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = child;
    }
}

#[cfg(windows)]
mod job_object {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    #[repr(C)]
    struct IoCounters {
        values: [u64; 6],
    }

    /// JOBOBJECT_BASIC_LIMIT_INFORMATION
    #[repr(C)]
    struct BasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    /// JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    #[repr(C)]
    struct ExtendedLimitInformation {
        basic: BasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> isize;
        fn SetInformationJobObject(job: isize, class: i32, info: *const c_void, length: u32) -> i32;
        fn AssignProcessToJobObject(job: isize, process: isize) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }

    /// The job handle, or 0 when it could not be made. It is never closed by
    /// us: Windows closes it when this process ends, and that kills the job.
    static JOB: OnceLock<isize> = OnceLock::new();

    fn create() -> isize {
        // SAFETY: CreateJobObjectW takes two optional pointers and both are
        // null (default security, no name). SetInformationJobObject reads
        // `length` bytes from `info`, which points at a live, fully
        // initialized `ExtendedLimitInformation` of exactly that size. The
        // struct is plain integers, so the all-zero value is valid.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if job == 0 {
                return 0;
            }
            let mut info: ExtendedLimitInformation = std::mem::zeroed();
            info.basic.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                &info as *const ExtendedLimitInformation as *const c_void,
                std::mem::size_of::<ExtendedLimitInformation>() as u32,
            );
            if ok == 0 {
                CloseHandle(job);
                return 0;
            }
            job
        }
    }

    pub(super) fn assign(process: isize) {
        let job = *JOB.get_or_init(create);
        if job == 0 || process == 0 {
            return;
        }
        // SAFETY: `job` is a job handle this module created and never closes.
        // `process` is the handle of a child that the caller still owns, so
        // it is open for the length of this call. A failure is ignored: the
        // exit hook and `kill_on_drop` still stop the child.
        unsafe {
            AssignProcessToJobObject(job, process);
        }
    }
}
#[cfg(test)] #[path = "ffmpeg_tests.rs"] mod tests;
