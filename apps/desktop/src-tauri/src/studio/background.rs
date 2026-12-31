//! Backstage without its window: closing the main window keeps the app in
//! the tray (Windows) or menu bar (macOS), so the capture shortcuts go on
//! working. "Quit Backstage" in the tray menu, or the setting off, really
//! ends it, and then nothing listens any more.
//!
//! The window is hidden, not destroyed: its page runs the recorder.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, CloseRequestApi, Manager, Window};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use super::{capture_settings, tray};
use crate::private_settings::{self, TRAY_NOTICE_KEY};
use crate::update_install;

/// Whether this system gets a tray or menu bar icon. Linux desktops do not
/// agree on one, so there a closed window ends the app.
pub const HAS_TRAY: bool = cfg!(any(target_os = "windows", target_os = "macos"));

/// The start at sign-in passes this: Backstage starts in the tray.
pub const HIDDEN_ARG: &str = "--hidden";

/// A restart hands its arguments on. This variable goes with it and says the
/// new process is not a sign-in, so its window must show.
const STARTED_ENV: &str = "BACKSTAGE_STARTED";

const MAIN: &str = "main";

/// Set by a real quit, so the close of the window goes through.
static QUITTING: AtomicBool = AtomicBool::new(false);
/// This process started without its window.
static STARTED_HIDDEN: AtomicBool = AtomicBool::new(false);

// ---------------------------------------------------------------------------
// Pure rules (tested in `background_tests.rs`)
// ---------------------------------------------------------------------------

/// Whether a close of the main window only hides it. Never without an icon
/// to bring it back.
fn close_only_hides(quitting: bool, icon_shows: bool, keep_in_tray: bool) -> bool {
    !quitting && icon_shows && keep_in_tray
}

/// Whether these arguments ask for a start in the tray.
fn asks_for_hidden(mut args: impl Iterator<Item = String>, restarted: bool) -> bool {
    HAS_TRAY && !restarted && args.any(|arg| arg == HIDDEN_ARG)
}

fn notice_text() -> &'static str {
    if cfg!(target_os = "macos") {
        "Backstage stays in the menu bar, so your recording and screenshot shortcuts keep working. To quit, click its icon and choose Quit Backstage. You can change this in Settings, Capture."
    } else {
        "Backstage stays in the tray, so your recording and screenshot shortcuts keep working. To quit, right-click its icon and choose Quit Backstage. You can change this in Settings, Capture."
    }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

/// Whether this start is one in the tray. Reads the arguments only.
pub(crate) fn starts_hidden() -> bool {
    asks_for_hidden(std::env::args().skip(1), std::env::var_os(STARTED_ENV).is_some())
}

/// Before the app is built: a start at sign-in creates the main window
/// hidden, so it does not flash up.
pub fn prepare_start(config: &mut tauri::Config) {
    if starts_hidden() {
        STARTED_HIDDEN.store(true, Ordering::SeqCst);
        for window in &mut config.app.windows {
            window.visible = false;
        }
    }
    // Before any other thread runs.
    std::env::set_var(STARTED_ENV, "1");
}

/// In the app's setup: the tray icon, and the window after all when nothing
/// would be left to open it with.
pub fn start(app: &AppHandle) {
    if let Err(error) = tray::create(app) {
        eprintln!("[tray] no icon: {error}");
    }
    if STARTED_HIDDEN.load(Ordering::SeqCst) && !hides_on_close(app) {
        show_main(app);
    }
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

/// Brings the main window back from the tray, the taskbar or behind others.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hides_on_close(app: &AppHandle) -> bool {
    close_only_hides(
        QUITTING.load(Ordering::SeqCst),
        tray::is_shown(),
        capture_settings::load(app).keep_in_tray,
    )
}

/// The user closed a window. True when it was the main window and it only
/// went to the tray: then nothing else of the close may happen.
pub fn hide_on_close(window: &Window, api: &CloseRequestApi) -> bool {
    if window.label() != MAIN || !hides_on_close(window.app_handle()) {
        return false;
    }
    api.prevent_close();
    if window.hide().is_err() {
        return true;
    }
    say_where_it_went(window.app_handle());
    true
}

/// Once per computer: the first close says where Backstage is now.
fn say_where_it_went(app: &AppHandle) {
    let Ok(dir) = super::app_data_dir(app) else {
        return;
    };
    if private_settings::is_set(&dir, TRAY_NOTICE_KEY) {
        return;
    }
    let saved = private_settings::update(&dir, |values| {
        values.insert(TRAY_NOTICE_KEY.to_string(), true.into());
    });
    // Not saved: it would come back at every close, so it stays away.
    if saved.is_ok() {
        app.dialog()
            .message(notice_text())
            .title("Backstage is still running")
            .kind(MessageDialogKind::Info)
            .show(|_| {});
    }
}

/// Ends Backstage. The window closes the normal way, so a waiting update is
/// installed and a running recording is saved first.
pub fn quit(app: &AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    let closing = app.get_webview_window(MAIN).is_some_and(|window| window.close().is_ok());
    if !closing {
        app.exit(0);
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Whether closing the main window ends the app now. The update flow asks:
/// it installs a waiting update only on a real quit.
#[tauri::command]
pub async fn studio_close_quits(app: AppHandle) -> bool {
    !hides_on_close(&app)
}

/// The page does not close yet: a job still runs and it asks the user first.
/// The window comes back for that question, and until the answer Backstage
/// goes on as if nobody had quit.
#[tauri::command]
pub async fn studio_quit_hold(app: AppHandle) {
    QUITTING.store(false, Ordering::SeqCst);
    update_install::call_off_close();
    show_main(&app);
}

/// The answer to that question: quit, also with the job still running.
#[tauri::command]
pub async fn studio_quit(app: AppHandle) {
    quit(&app);
}

#[cfg(test)]
#[path = "background_tests.rs"]
mod tests;
