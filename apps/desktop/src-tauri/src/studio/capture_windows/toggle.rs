//! The toggle shortcut of the toolbar.

use std::time::Instant;

use tauri::{AppHandle, Manager};

use super::super::capture_shortcuts::{tell_main, CaptureShortcutEvent};
use super::super::{capture_log, elapsed_ms, lock, studio_state, StudioResult};
use super::{hide_hud, show_hud, HudAnchor, HUD_LABEL};

/// What a press of the toggle shortcut does to the HUD window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HudToggle {
    Show,
    Hide,
    /// Only a screenshot preview is up: the toolbar takes its place.
    ReplacePreview,
}

/// The webview puts a preview, and nothing else, at the bottom right.
fn hud_toggle(visible: bool, anchor: HudAnchor) -> HudToggle {
    match (visible, anchor) {
        (false, _) => HudToggle::Show,
        (true, HudAnchor::BottomRight) => HudToggle::ReplacePreview,
        (true, HudAnchor::BottomCenter) => HudToggle::Hide,
    }
}

/// The toggle shortcut: hides a visible toolbar, otherwise shows it where
/// and as large as the webview last asked for, without taking focus.
pub(crate) async fn toggle_hud(app: &AppHandle) -> StudioResult<()> {
    let started = Instant::now();
    let visible = app
        .get_webview_window(HUD_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    let anchor = lock(&studio_state(app)?.capture_windows.hud).anchor;
    match hud_toggle(visible, anchor) {
        HudToggle::Show => show_hud(app, false).await?,
        HudToggle::Hide => hide_hud(app)?,
        // The main window asks for the toolbar as its own menu does.
        HudToggle::ReplacePreview => tell_main(app, CaptureShortcutEvent::new("showToolbar"))?,
    }
    capture_log("toolbar-toggle", elapsed_ms(started));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_toggle_never_hides_a_screenshot_preview() {
        assert_eq!(hud_toggle(true, HudAnchor::BottomRight), HudToggle::ReplacePreview);
        assert_eq!(hud_toggle(true, HudAnchor::BottomCenter), HudToggle::Hide);
        assert_eq!(hud_toggle(false, HudAnchor::BottomRight), HudToggle::Show);
        assert_eq!(hud_toggle(false, HudAnchor::BottomCenter), HudToggle::Show);
    }
}
