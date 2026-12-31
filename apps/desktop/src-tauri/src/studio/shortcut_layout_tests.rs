use super::*;

fn us(place: u16, shift: bool) -> Option<char> {
    let sign = KEYS.iter().find(|(_, own, _)| *own == place)?.2;
    Some(if shift { sign.to_ascii_uppercase() } else { sign })
}

/// A French keyboard, as far as it differs from the US one.
fn french(place: u16, shift: bool) -> Option<char> {
    let (plain, shifted) = match place {
        0x00 => ('q', 'Q'),
        0x0c => ('a', 'A'),
        0x06 => ('w', 'W'),
        0x0d => ('z', 'Z'),
        0x29 => ('m', 'M'),
        0x2e => (',', '?'),
        0x2b => (';', '.'),
        0x12 => ('&', '1'),
        _ => return us(place, shift),
    };
    Some(if shift { shifted } else { plain })
}

fn placed(text: &str, typed: fn(u16, bool) -> Option<char>) -> Shortcut {
    moved(text.parse().unwrap(), &moved_keys(typed))
}

fn at(place: &str) -> Shortcut {
    place.parse().unwrap()
}

#[test]
fn a_us_keyboard_moves_nothing() {
    assert_eq!(moved_keys(us), []);
    assert_eq!(placed("Alt+Shift+S", us), at("Alt+Shift+S"));
}

#[test]
fn a_french_keyboard_has_the_letters_elsewhere() {
    assert_eq!(placed("Alt+Shift+A", french), at("Alt+Shift+Q"));
    assert_eq!(placed("Alt+Shift+Q", french), at("Alt+Shift+A"));
    assert_eq!(placed("Super+M", french), at("Super+;"));
    assert_eq!(placed("Super+,", french), at("Super+M"));
    // The same place on both.
    assert_eq!(placed("Alt+Shift+S", french), at("Alt+Shift+S"));
}

#[test]
fn the_digits_need_shift_there_and_stay_in_their_row() {
    assert_eq!(placed("Alt+Shift+1", french), at("Alt+Shift+1"));
}

#[test]
fn keys_without_a_sign_stay() {
    assert_eq!(placed("Alt+F5", french), at("Alt+F5"));
    assert_eq!(placed("Alt+Up", french), at("Alt+Up"));
}
