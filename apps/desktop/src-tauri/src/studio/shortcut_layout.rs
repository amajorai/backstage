//! Where the key of a shortcut is on this keyboard.
//!
//! A saved shortcut names the letter on the key ("Alt+Shift+A"). Windows and
//! Linux register it as that letter. macOS registers a place instead, and the
//! global-shortcut plugin takes the place the letter has on a US keyboard: on
//! a French one, Option+Shift+A would be the key with Q on it. So on a Mac
//! the letter is looked up in the keyboard layout that is in use.

use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{Code, Shortcut};

use super::lock;

#[cfg(any(target_os = "macos", test))]
type Key = (Code, u16, char);

/// The keys with a letter, digit or sign on them, how macOS counts their
/// place, and what a US keyboard has there.
#[cfg(any(target_os = "macos", test))]
#[rustfmt::skip]
const KEYS: [Key; 47] = [
    (Code::KeyA, 0x00, 'a'), (Code::KeyS, 0x01, 's'), (Code::KeyD, 0x02, 'd'), (Code::KeyF, 0x03, 'f'),
    (Code::KeyH, 0x04, 'h'), (Code::KeyG, 0x05, 'g'), (Code::KeyZ, 0x06, 'z'), (Code::KeyX, 0x07, 'x'),
    (Code::KeyC, 0x08, 'c'), (Code::KeyV, 0x09, 'v'), (Code::KeyB, 0x0b, 'b'), (Code::KeyQ, 0x0c, 'q'),
    (Code::KeyW, 0x0d, 'w'), (Code::KeyE, 0x0e, 'e'), (Code::KeyR, 0x0f, 'r'), (Code::KeyY, 0x10, 'y'),
    (Code::KeyT, 0x11, 't'), (Code::Digit1, 0x12, '1'), (Code::Digit2, 0x13, '2'), (Code::Digit3, 0x14, '3'),
    (Code::Digit4, 0x15, '4'), (Code::Digit6, 0x16, '6'), (Code::Digit5, 0x17, '5'), (Code::Equal, 0x18, '='),
    (Code::Digit9, 0x19, '9'), (Code::Digit7, 0x1a, '7'), (Code::Minus, 0x1b, '-'), (Code::Digit8, 0x1c, '8'),
    (Code::Digit0, 0x1d, '0'), (Code::BracketRight, 0x1e, ']'), (Code::KeyO, 0x1f, 'o'), (Code::KeyU, 0x20, 'u'),
    (Code::BracketLeft, 0x21, '['), (Code::KeyI, 0x22, 'i'), (Code::KeyP, 0x23, 'p'), (Code::KeyL, 0x25, 'l'),
    (Code::KeyJ, 0x26, 'j'), (Code::Quote, 0x27, '\''), (Code::KeyK, 0x28, 'k'), (Code::Semicolon, 0x29, ';'),
    (Code::Backslash, 0x2a, '\\'), (Code::Comma, 0x2b, ','), (Code::Slash, 0x2c, '/'), (Code::KeyN, 0x2d, 'n'),
    (Code::KeyM, 0x2e, 'm'), (Code::Period, 0x2f, '.'), (Code::Backquote, 0x32, '`'),
];

/// The keys that are elsewhere than on a US keyboard, each with its place.
/// `typed` is the sign of a place, without and with Shift. A sign that needs
/// Shift counts too: the digits of a French keyboard. A sign the keyboard
/// lacks is left out and keeps its US place.
#[cfg(any(target_os = "macos", test))]
fn moved_keys(typed: impl Fn(u16, bool) -> Option<char>) -> Vec<(Code, Code)> {
    let has = |place: u16, shift: bool, sign: char| typed(place, shift).is_some_and(|c| c.to_ascii_lowercase() == sign);
    KEYS.iter()
        .filter_map(|&(code, own, sign)| {
            let place = [false, true].into_iter().find_map(|shift| {
                if has(own, shift, sign) {
                    return Some(code);
                }
                let found = KEYS.iter().find(|(_, place, _)| has(*place, shift, sign));
                found.map(|(place, _, _)| *place)
            })?;
            (place != code).then_some((code, place))
        })
        .collect()
}

/// The result of the last `refresh`. Empty but on a Mac without a US keyboard.
static MOVED: Mutex<Vec<(Code, Code)>> = Mutex::new(Vec::new());

/// The shortcut to register for the one the user reads.
pub fn on_this_keyboard(shortcut: Shortcut) -> Shortcut {
    moved(shortcut, &lock(&MOVED))
}

fn moved(shortcut: Shortcut, keys: &[(Code, Code)]) -> Shortcut {
    match keys.iter().find(|(code, _)| *code == shortcut.key) {
        Some((_, place)) => Shortcut::new(Some(shortcut.mods), *place),
        None => shortcut,
    }
}

/// Reads the keyboard layout in use. Blocks: macOS answers on the main thread
/// only, so call it from another one, like the plugin's own functions.
#[cfg(target_os = "macos")]
pub fn refresh(app: &AppHandle) {
    let (send, receive) = std::sync::mpsc::channel();
    let asked = app.run_on_main_thread(move || {
        let _ = send.send(mac::current().map(|layout| moved_keys(|place, shift| layout.typed(place, shift))));
    });
    if let (Ok(()), Ok(Some(keys))) = (asked, receive.recv()) {
        *lock(&MOVED) = keys;
    }
}

#[cfg(not(target_os = "macos"))]
pub fn refresh(_app: &AppHandle) {}

#[cfg(target_os = "macos")]
#[path = "shortcut_layout_mac.rs"]
mod mac;

#[cfg(test)]
#[path = "shortcut_layout_tests.rs"]
mod tests;
