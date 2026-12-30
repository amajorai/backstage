//! One Backstage at a time (Windows). Since the app can stay in the tray, a
//! click on its shortcut would otherwise start a second copy beside the
//! hidden one, without any shortcuts of its own. The second copy asks the
//! first to show its window and ends. macOS does this by itself.
//!
//! Released builds only: a development build shares the app's identifier and
//! must be able to run beside the installed app.

use tauri::AppHandle;

use windows::core::HSTRING;
use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows::Win32::System::Threading::{CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE};
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

use crate::studio::background;

/// How long a new copy waits for the old one to end: a restart after an
/// update starts the new copy while the old one is on its way out.
const HANDOVER_MS: u32 = 5000;

const fn is_on() -> bool {
    cfg!(not(debug_assertions))
}

/// Per user session, named after the app's identifier.
fn object_name(identifier: &str, what: &str) -> HSTRING {
    HSTRING::from(format!("Local\\{identifier}.{what}"))
}

/// Signalled by a second copy: "show your window".
fn show_event(identifier: &str) -> windows::core::Result<HANDLE> {
    // SAFETY: plain call; the name lives through it. Auto-reset, not set.
    unsafe { CreateEventW(None, false, false, &object_name(identifier, "show")) }
}

/// Before the app is built. Ends this process when another copy runs. When
/// Windows refuses any of it, the app starts as it always did.
pub fn exit_if_running(identifier: &str) {
    if !is_on() {
        return;
    }
    // SAFETY: plain call; the name lives through it. The handle stays open
    // until the process ends, which is what holds the place.
    let Ok(mutex) = (unsafe { CreateMutexW(None, false, &object_name(identifier, "instance")) }) else {
        return;
    };
    // SAFETY: the handle is open. An ended owner counts as free.
    if unsafe { WaitForSingleObject(mutex, 0) } != WAIT_TIMEOUT {
        return;
    }
    if !background::starts_hidden() {
        if let Ok(event) = show_event(identifier) {
            // SAFETY: the user just started this process, so it may hand on
            // the right to come to the front; the event handle is open.
            unsafe {
                let _ = AllowSetForegroundWindow(ASFW_ANY);
                let _ = SetEvent(event);
            }
        }
    }
    // SAFETY: the handle is open.
    if unsafe { WaitForSingleObject(mutex, HANDOVER_MS) } == WAIT_TIMEOUT {
        std::process::exit(0);
    }
}

/// In the app's setup: shows the window whenever a second copy asks.
pub fn listen(app: &AppHandle) {
    if !is_on() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(event) = show_event(&app.config().identifier) else {
            return;
        };
        // SAFETY: the handle is open for the life of this thread.
        while unsafe { WaitForSingleObject(event, INFINITE) } == WAIT_OBJECT_0 {
            background::show_main(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::object_name;

    #[test]
    fn the_names_are_per_session_and_per_app() {
        assert_eq!(object_name("com.example.app", "show").to_string(), "Local\\com.example.app.show");
        assert_ne!(object_name("a", "show"), object_name("a", "instance"));
    }
}
