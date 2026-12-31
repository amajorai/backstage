//! A panic in Rust, written down for the next start (`report_files`).
//!
//! The message of a panic can hold anything the code had in its hands: a
//! path, a title, a piece of text. So only the words of the code itself stay
//! (`without_values`); where it happened is what finds the bug.

use std::panic::PanicHookInfo;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::gate;
use super::os_name::os_name;
use super::problem_report::{KeptReport, ProblemReport, ReportKind};
use super::report_files::ReportFiles;
use super::TelemetryKind;

/// Panics kept per run: the first ones are the cause of the rest.
const MAX_PER_RUN: usize = 3;
const MAX_MESSAGE_CHARS: usize = 300;
/// Folders and file of the place a panic names: enough to know the crate.
const PLACE_PARTS: usize = 4;
const VALUE: &str = "[value]";
const SECRET_WORDS: &[&str] = &["password", "passphrase", "secret", "token", "apikey", "api_key", "bearer"];

/// Code in backticks that Rust's own messages name.
fn is_code(quoted: &str) -> bool {
    matches!(quoted, "None" | "Some" | "Ok" | "Err")
        || (quoted.contains("::") && !quoted.contains(char::is_whitespace))
}

/// The first line with everything in quotes replaced.
fn without_quotes(line: &str) -> String {
    let mut kept = String::new();
    let mut rest = line;
    while let Some(start) = rest.find(['`', '"']) {
        let quote = &rest[start..=start];
        kept.push_str(&rest[..start]);
        let inside = &rest[start + 1..];
        let end = inside.find(quote);
        let quoted = &inside[..end.unwrap_or(inside.len())];
        if quote == "`" && end.is_some() && is_code(quoted) {
            kept.push_str(quoted);
        } else {
            kept.push_str(VALUE);
        }
        rest = end.map_or("", |end| &inside[end + 1..]);
    }
    kept.push_str(rest);
    kept
}

/// A word that can be a path, an address, a key or an email address.
fn is_private(word: &str) -> bool {
    let long_number = word.len() >= 20 && word.bytes().any(|b| b.is_ascii_digit());
    let lower = word.to_ascii_lowercase();
    long_number
        || word.contains(['/', '\\', '@', '%'])
        || SECRET_WORDS.iter().any(|secret| lower.contains(secret))
}

/// The panic message without the values in it. From the first private word
/// on nothing stays: a path can go on after a space.
fn without_values(message: &str) -> String {
    let line = without_quotes(message.lines().next().unwrap_or_default());
    let mut words = Vec::new();
    for word in line.split_whitespace() {
        if is_private(word) {
            words.push(VALUE);
            break;
        }
        words.push(word);
    }
    let text: String = words.join(" ").chars().take(MAX_MESSAGE_CHARS).collect();
    if text.is_empty() { "A panic without a message".into() } else { text }
}

/// The end of the source path a panic names, without the build machine's
/// folders.
fn place(file: &str, line: u32, column: u32) -> String {
    let file = file.replace('\\', "/");
    let parts: Vec<&str> = file.split('/').filter(|part| !part.is_empty()).collect();
    let end = parts[parts.len().saturating_sub(PLACE_PARTS)..].join("/");
    format!("{end}:{line}:{column}")
}

/// `2026-12-30T08:00:00.000Z`, in UTC.
pub(super) fn iso_time(time: SystemTime) -> String {
    let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    let (days, second) = (since.as_secs() / 86_400, since.as_secs() % 86_400);
    // Days to a date in the Gregorian calendar, in years that start in March.
    let shifted = days + 719_468;
    let (era, day_of_era) = (shifted / 146_097, shifted % 146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let march_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * march_month + 2) / 5 + 1;
    let month = if march_month < 10 { march_month + 3 } else { march_month - 9 };
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        second / 3_600,
        second / 60 % 60,
        second % 60,
        since.subsec_millis()
    )
}

/// Not from the random number generator, which a panic may have broken.
pub(super) fn error_id(time: SystemTime) -> String {
    let nanos = time.duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    // The low bits are the ones that change.
    format!("{:08x}", (nanos as u32) ^ std::process::id().rotate_left(16))
}

fn note(message: &str, place: Option<String>, thread: Option<&str>, now: SystemTime) -> KeptReport {
    let place = place.unwrap_or_else(|| "an unknown place".into());
    let thread: String = thread.unwrap_or("without a name").chars().take(60).collect();
    KeptReport::new(ProblemReport {
        error_id: error_id(now),
        kind: ReportKind::Panic,
        log: None,
        message: without_values(message),
        occurred_at: iso_time(now),
        page: None,
        stack: Some(format!("at {place}\nthread {thread}")),
        steps: Vec::new(),
    })
}

fn keep(files: &ReportFiles, info: &PanicHookInfo<'_>) {
    static KEPT: AtomicUsize = AtomicUsize::new(0);
    // The saved switch is not read here: the panic may hold the lock of the
    // settings. A report the user does not want is deleted at the next start.
    if gate::switch(TelemetryKind::Logging).is_known_off()
        || KEPT.fetch_add(1, Ordering::SeqCst) >= MAX_PER_RUN
    {
        return;
    }
    let payload = info.payload();
    let message = payload
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
        .unwrap_or_default();
    let place = info.location().map(|at| place(at.file(), at.line(), at.column()));
    let thread = std::thread::current();
    let _ = files.keep(&note(message, place, thread.name(), SystemTime::now()));
}

/// Keeps the panics of this run, after what already happens on a panic.
pub(super) fn install(files: ReportFiles) {
    // Asked now, so the hook only reads it.
    os_name();
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        previous(info);
        keep(&files, info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn rusts_own_messages_stay_readable() {
        for (message, kept) in [
            ("called `Option::unwrap()` on a `None` value", "called Option::unwrap() on a None value"),
            ("index out of bounds: the len is 3 but the index is 7", "index out of bounds: the len is 3 but the index is 7"),
            ("", "A panic without a message"),
        ] {
            assert_eq!(without_values(message), kept);
        }
    }

    #[test]
    fn values_do_not_stay_in_a_message() {
        for (message, kept) in [
            (
                "called `Result::unwrap()` on an `Err` value: Os { code: 2, message: \"no Holiday film.mp4\" }",
                "called Result::unwrap() on an Err value: Os { code: 2, message: [value] }",
            ),
            (
                "byte index 5 is not a char boundary; it is inside 'é' (bytes 4..6) of `what was said`",
                "byte index 5 is not a char boundary; it is inside 'é' (bytes 4..6) of [value]",
            ),
            ("slicing `an open quote", "slicing [value]"),
            ("cannot open C:\\Users\\Some One\\My film.mp4 now", "cannot open [value]"),
            ("cannot open /home/someone/a b.mp4", "cannot open [value]"),
            ("mail to person@example.com failed", "mail to [value]"),
            ("token: abc def", "[value]"),
            ("key a1b2c3d4e5f6a7b8c9d0e1f2 refused", "key [value]"),
            ("left is not right\n  left: \"private\"", "left is not right"),
        ] {
            assert_eq!(without_values(message), kept, "{message}");
        }
    }

    #[test]
    fn a_place_has_no_folders_of_the_build_machine() {
        assert_eq!(place("src\\studio\\recorder.rs", 12, 5), "src/studio/recorder.rs:12:5");
        assert_eq!(
            place("/Users/someone/.cargo/registry/src/index/tokio-1.40.0/src/task/core.rs", 3, 1),
            "tokio-1.40.0/src/task/core.rs:3:1"
        );
    }

    #[test]
    fn a_time_is_written_in_utc() {
        for (seconds, millis, text) in [
            (0, 0, "1970-01-01T00:00:00.000Z"),
            (951_782_400, 5, "2000-02-29T00:00:00.005Z"),
            (1_798_588_800 + 3_661, 120, "2026-12-30T01:01:01.120Z"),
        ] {
            let time = UNIX_EPOCH + Duration::from_secs(seconds) + Duration::from_millis(millis);
            assert_eq!(iso_time(time), text);
        }
    }

    #[test]
    fn a_note_is_kept_and_read_again_at_the_next_start() {
        let folder = tempfile::tempdir().expect("a folder");
        let files = ReportFiles::new(folder.path());
        let note = note("list is empty", Some("src/a.rs:1:2".into()), Some("main"), SystemTime::now());
        assert!(files.keep(&note).is_some());
        let waiting = ReportFiles::new(folder.path()).waiting();
        assert_eq!(waiting.len(), 1);
        let report = &waiting[0].report.report;
        assert_eq!(report.kind, ReportKind::Panic);
        assert_eq!(report.message, "list is empty");
        assert_eq!(report.stack.as_deref(), Some("at src/a.rs:1:2\nthread main"));
    }
}
