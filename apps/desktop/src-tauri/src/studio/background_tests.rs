use super::{asks_for_hidden, close_only_hides, notice_text, HAS_TRAY, HIDDEN_ARG};

fn args(list: &[&str]) -> std::vec::IntoIter<String> {
    list.iter().map(|arg| (*arg).to_string()).collect::<Vec<_>>().into_iter()
}

#[test]
fn a_close_hides_only_with_an_icon_and_the_setting_on() {
    assert!(close_only_hides(false, true, true));
    assert!(!close_only_hides(false, true, false), "the setting is off");
    assert!(!close_only_hides(false, false, true), "nothing could open it again");
}

#[test]
fn a_real_quit_always_closes() {
    assert!(!close_only_hides(true, true, true));
}

#[test]
fn only_a_start_at_sign_in_is_hidden() {
    assert_eq!(asks_for_hidden(args(&[HIDDEN_ARG]), false), HAS_TRAY);
    assert_eq!(asks_for_hidden(args(&["--other", HIDDEN_ARG]), false), HAS_TRAY);
    assert!(!asks_for_hidden(args(&[]), false));
    assert!(!asks_for_hidden(args(&["--hidden-thing"]), false));
}

#[test]
fn a_restart_of_a_hidden_start_shows_the_window() {
    assert!(!asks_for_hidden(args(&[HIDDEN_ARG]), true));
}

#[test]
fn the_notice_says_how_to_quit() {
    assert!(notice_text().contains("Quit Backstage"));
}
