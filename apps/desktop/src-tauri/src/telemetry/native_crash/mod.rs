//! A crash outside Rust's own checks (an access violation, an illegal
//! instruction, a stack overflow, an abort in a C or C++ library), written
//! down for the next start. A panic has its own note (`panic_note`).
//!
//! Each run makes an empty file in `crash-notes` before anything can go
//! wrong and keeps it open and locked. Only the crash handler writes in it
//! (`handler`). So an empty file is a run that quit, was killed or lost its
//! power, and says nothing. The lock tells a second copy of the app
//! that the file still belongs to a running one.
//!
//! A note names the error, the program part and the offset in it, and the
//! thread. No memory, no paths, no text the app worked with.
//!
//! Not caught, because the system ends the process without asking it: a
//! fast fail on Windows (`std::process::abort`, a buffer check of C++), the
//! kill of a process that uses too much memory, and a stack overflow on a
//! thread a C library made without room for a handler.
//!
//! The `crash-handler` crate was looked at. It has the same system calls for
//! programs that write a memory dump, but no module and no note, takes a lock
//! in the handler, and brings three more crates.

mod handler;
#[cfg(target_os = "macos")]
mod images;
#[cfg(target_os = "linux")]
mod maps;
#[cfg(unix)]
#[path = "unix.rs"]
mod system;
#[cfg(windows)]
#[path = "windows.rs"]
mod system;
#[cfg(test)]
mod tests;

use std::fs::{File, OpenOptions, TryLockError};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use super::os_name::os_name;
use super::panic_note::{error_id, iso_time};
use super::problem_report::{KeptReport, ProblemReport, ReportKind};

const FOLDER: &str = "crash-notes";
const MAX_NOTE_BYTES: u64 = 4_096;
const MAX_MODULE_CHARS: usize = 80;

/// What an error code of the system means; the code stands next to it.
fn meaning(code: &str) -> &'static str {
    match code {
        "0xc0000005" | "SIGSEGV" => "access violation",
        "0xc0000006" => "a page could not be read from disk",
        "SIGBUS" => "bus error",
        "0xc000001d" | "SIGILL" => "illegal instruction",
        "0xc0000096" => "privileged instruction",
        "0xc00000fd" | "SIGSEGV-stack" | "SIGBUS-stack" => "stack overflow",
        "0xc0000374" => "damaged heap",
        "0xc0000094" => "division by zero",
        "SIGFPE" => "arithmetic error",
        "0x80000003" | "SIGTRAP" => "breakpoint",
        "0xe06d7363" => "a C++ exception nobody caught",
        "SIGABRT" => "abort",
        _ => "system error",
    }
}

fn is_code(text: &str) -> bool {
    (3..=20).contains(&text.len())
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// A module with any other name is not one of ours or of the system, and a
/// person may have chosen it.
fn module_name(text: &str) -> &str {
    let plain = !text.is_empty()
        && text.len() <= MAX_MODULE_CHARS
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b));
    if plain { text } else { "another-module" }
}

/// A note as a report; `None` when it is empty or not whole.
fn report(note: &str, crashed_at: SystemTime) -> Option<KeptReport> {
    // The last line has no end when the power went during the write.
    let whole = &note[..=note.rfind('\n')?];
    let value = |key: &str| {
        whole.lines().find_map(|line| line.strip_prefix(key)?.strip_prefix(' '))
    };
    let code = value("code").filter(|code| is_code(code))?;
    let thread = value("thread")?;
    let thread = if thread == "main" { "main" } else { "another" };
    let place = match (value("module"), value("offset").filter(|offset| is_code(offset))) {
        (Some(module), Some(offset)) => format!("{}+{offset}", module_name(module)),
        _ => "an unknown place".into(),
    };
    let report = KeptReport::of_run(
        value("app")?.to_string(),
        value("os")?.to_string(),
        ProblemReport {
            error_id: error_id(crashed_at),
            kind: ReportKind::Crash,
            log: None,
            message: format!("The app crashed: {} ({code})", meaning(code)),
            occurred_at: iso_time(crashed_at),
            page: None,
            stack: Some(format!("at {place}\nthread {thread}")),
            steps: Vec::new(),
        },
    );
    report.is_valid().then_some(report)
}

/// The report in one file of an earlier run, and the file removed. `None`
/// too while the run that made it still goes on.
fn take_file(path: &Path) -> Option<KeptReport> {
    let file = OpenOptions::new().read(true).write(true).open(path).ok()?;
    if let Err(TryLockError::WouldBlock) = file.try_lock() {
        return None;
    }
    let crashed_at = file.metadata().and_then(|about| about.modified()).ok();
    let mut bytes = Vec::new();
    let read = (&file).take(MAX_NOTE_BYTES).read_to_end(&mut bytes);
    // Empty first: a file that cannot be removed must not be told twice.
    let _ = file.set_len(0);
    drop(file);
    let _ = std::fs::remove_file(path);
    read.ok()?;
    report(&String::from_utf8_lossy(&bytes), crashed_at?)
}

/// The crashes of earlier runs. Each is given once.
pub(super) fn take(app_data_dir: &Path) -> Vec<KeptReport> {
    let Ok(entries) = std::fs::read_dir(app_data_dir.join(FOLDER)) else {
        return Vec::new();
    };
    entries.flatten().filter_map(|entry| take_file(&entry.path())).collect()
}

/// The empty file of this run, open and locked.
fn new_file(folder: &Path) -> Option<File> {
    std::fs::create_dir_all(folder).ok()?;
    let name = format!("run-{}-{}.txt", std::process::id(), error_id(SystemTime::now()));
    let path: PathBuf = folder.join(name);
    let file = OpenOptions::new().create_new(true).read(true).write(true).open(path).ok()?;
    // A disk without locks is no reason to go without a note.
    let _ = file.try_lock();
    Some(file)
}

/// Writes a note when this process crashes, unless `is_off` says no then.
/// Called on the main thread. What the system does with a crash stays as it
/// is: its own report, its dialog and the exit code.
pub(super) fn install(app_data_dir: &Path, is_off: fn() -> bool) {
    let Some(file) = new_file(&app_data_dir.join(FOLDER)) else {
        return;
    };
    let head = format!("app {}\nos {}\n", env!("CARGO_PKG_VERSION"), os_name());
    if handler::prepare(file, head, is_off, system::thread_id()) {
        system::install();
    }
}
