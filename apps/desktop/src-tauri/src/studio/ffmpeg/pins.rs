//! The pinned ffmpeg downloads: one row per platform with the size and the
//! SHA-256 of each asset, and the folder a verified install lands in.
//!
//! Source, sizes and hashes are the orchestrator's, from
//! `backstage-studio-scratch/findings/ffmpeg-verify.md` (28 Nov 2026): release
//! b6.1.1 of eugeneware/ffmpeg-static, ffmpeg 6.1.1. Each asset is ONE
//! gzip-compressed executable. Only the Windows pair was executed there; the
//! macOS and Linux files are hashed but not run yet.

use std::path::PathBuf;

use tauri::AppHandle;

use super::MAX_DOWNLOAD_BYTES;
use crate::studio::{app_data_dir, StudioError, StudioResult};

/// Version of the managed build. It is also the folder name under
/// `<app_data>/bin/ffmpeg/`, so it may hold only letters, digits, `.`, `-`, `_`.
pub const FFMPEG_PIN_VERSION: &str = "6.1.1";

/// Every asset URL is this prefix plus the asset name. HTTPS only.
pub(super) const PIN_BASE_URL: &str = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/";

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

pub(super) const FFMPEG_PINS: &[FfmpegPin] = &[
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

pub(super) fn current_target() -> Option<&'static str> {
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

pub(super) fn pin_version_is_valid() -> bool {
    let version = FFMPEG_PIN_VERSION;
    !version.is_empty()
        && version.len() <= 40
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
}

pub(super) fn asset_is_valid(asset: &PinnedAsset) -> bool {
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
pub(super) fn current_pin() -> Result<&'static FfmpegPin, String> {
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

pub(super) fn managed_dir(app: &AppHandle) -> StudioResult<PathBuf> {
    if !pin_version_is_valid() {
        return Err(StudioError::new("No ffmpeg version is pinned in this build."));
    }
    Ok(app_data_dir(app)?
        .join("bin")
        .join("ffmpeg")
        .join(FFMPEG_PIN_VERSION))
}
