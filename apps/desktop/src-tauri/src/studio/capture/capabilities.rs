//! What this computer can capture.

use super::*;

#[cfg(target_os = "windows")]
pub(super) fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    CaptureCapabilities {
        screen: true,
        window: true,
        region: true,
        // WASAPI loopback (`system_audio.rs`). macOS and Linux have none here.
        system_audio: true,
        reason: None,
        permission: "granted",
    }
}

#[cfg(target_os = "macos")]
pub(super) fn platform_capabilities(app: &AppHandle) -> CaptureCapabilities {
    let permission = if mac::preflight() {
        "granted"
    } else if mac::was_asked(app) {
        "denied"
    } else {
        "unknown"
    };
    CaptureCapabilities {
        screen: true,
        window: false,
        region: true,
        system_audio: false,
        reason: None,
        permission,
    }
}

/// The X11 display name from `DISPLAY`, when it looks like one. Only this
/// checked value ever reaches the ffmpeg command line.
#[cfg(target_os = "linux")]
pub(super) fn x11_display() -> Option<String> {
    let value = std::env::var("DISPLAY").ok()?;
    let ok = !value.is_empty()
        && value.len() <= 64
        && value.contains(':')
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == ':' || c == '.' || c == '-' || c == '_');
    if ok {
        Some(value)
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
pub(super) fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    let wayland = std::env::var_os("WAYLAND_DISPLAY")
        .map(|value| !value.is_empty())
        .unwrap_or(false)
        || std::env::var("XDG_SESSION_TYPE")
            .map(|value| value.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false);
    // On a Wayland session the X server is XWayland, which shows x11grab a
    // black screen. That is not a working X11 for capture.
    let reason = if wayland {
        Some(
            "Screen recording does not work on a Wayland session yet. \
             Log in with an X11 (Xorg) session to record the screen."
                .to_string(),
        )
    } else if x11_display().is_none() {
        Some("No X11 display was found (DISPLAY is not set), so the screen cannot be recorded.".to_string())
    } else {
        None
    };
    let screen = reason.is_none();
    CaptureCapabilities {
        screen,
        window: false,
        region: screen,
        system_audio: false,
        reason,
        permission: "granted",
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub(super) fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    CaptureCapabilities {
        screen: false,
        window: false,
        region: false,
        system_audio: false,
        reason: Some("Screen recording is not available on this system.".to_string()),
        permission: "granted",
    }
}
