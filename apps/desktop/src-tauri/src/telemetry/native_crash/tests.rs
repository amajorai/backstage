//! Each test starts this test program again as a child that really crashes
//! (`child`), and reads the note the child left.

use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

use super::*;

const WAY: &str = "BACKSTAGE_CRASH_TEST_WAY";
const FOLDER_KEY: &str = "BACKSTAGE_CRASH_TEST_FOLDER";
/// Set for a child without our handler.
const PLAIN: &str = "BACKSTAGE_CRASH_TEST_PLAIN";
const READY_FILE: &str = "ready";

extern "C" {
    /// Of the C runtime, as a C or C++ library would call it.
    fn abort() -> !;
}

#[inline(never)]
fn fill_the_stack(depth: usize) -> usize {
    let block = std::hint::black_box([depth; 512]);
    if depth == usize::MAX {
        return block[0];
    }
    fill_the_stack(depth + 1) + block[1]
}

fn crash(way: &str) {
    match way {
        // SAFETY: none, on purpose: each of these must end the process.
        "address" => unsafe {
            std::ptr::write_volatile(std::hint::black_box(16) as *mut u32, 1);
        },
        "instruction" => unsafe {
            #[cfg(target_arch = "x86_64")]
            std::arch::asm!("ud2");
            #[cfg(target_arch = "aarch64")]
            std::arch::asm!("udf #0");
        },
        "stack" => {
            std::hint::black_box(fill_the_stack(0));
        }
        "abort" => unsafe { abort() },
        "other-thread" => {
            let _ = std::thread::spawn(|| crash("address")).join();
        }
        #[cfg(windows)]
        "heap" => unsafe {
            use windows::Win32::System::Diagnostics::Debug::RaiseException;
            RaiseException(0xc000_0374, 1, None);
        },
        "wait" => std::thread::sleep(Duration::from_secs(120)),
        "quit" => std::process::exit(0),
        _ => {}
    }
}

/// The process that crashes. Does nothing in a normal run of the tests.
#[test]
fn child() {
    let (Ok(way), Ok(folder)) = (std::env::var(WAY), std::env::var(FOLDER_KEY)) else {
        return;
    };
    let folder = Path::new(&folder);
    if std::env::var(PLAIN).is_err() {
        install(folder, if way == "off" { || true } else { || false });
    }
    std::fs::write(folder.join(READY_FILE), "").expect("written");
    crash(if way == "off" { "address" } else { &way });
}

fn command(way: &str, folder: &Path) -> Command {
    let mut command = Command::new(std::env::current_exe().expect("this program"));
    command
        .args(["--exact", "telemetry::native_crash::tests::child", "--nocapture"])
        .env(WAY, way)
        .env(FOLDER_KEY, folder)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
}

fn start(way: &str, folder: &Path) -> Child {
    command(way, folder).spawn().expect("a child")
}

fn wait_until(what: &str, mut done: impl FnMut() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < Duration::from_secs(60), "{what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn note_files(folder: &Path) -> usize {
    std::fs::read_dir(folder.join(FOLDER)).map_or(0, |entries| entries.count())
}

/// Lets a child end in this way, and takes what it left.
fn after(way: &str) -> (ExitStatus, Vec<KeptReport>) {
    let folder = tempfile::tempdir().expect("a folder");
    let status = start(way, folder.path()).wait().expect("an exit code");
    assert!(folder.path().join(READY_FILE).exists(), "{way}: the child did not start");
    assert_eq!(note_files(folder.path()), 1, "{way}");
    let mut reports = Vec::new();
    // The system can take a moment to let go of the file of a dead process.
    wait_until("the file is free", || {
        reports.extend(take(folder.path()));
        note_files(folder.path()) == 0
    });
    assert!(take(folder.path()).is_empty(), "{way}: given twice");
    (status, reports)
}

/// How the same crash ends without our handler.
fn without_us(way: &str) -> ExitStatus {
    let folder = tempfile::tempdir().expect("a folder");
    let status = command(way, folder.path()).env(PLAIN, "1").status().expect("an exit code");
    assert_eq!(note_files(folder.path()), 0);
    status
}

/// How the process ended for its parent: the exit code on Windows, the
/// signal elsewhere.
fn ending(status: ExitStatus) -> u32 {
    #[cfg(windows)]
    let ending = status.code();
    #[cfg(unix)]
    let ending = std::os::unix::process::ExitStatusExt::signal(&status);
    ending.expect("an ending") as u32
}

/// `at module+0x12ab`, without the numbers that change.
fn module_of(report: &KeptReport) -> String {
    let stack = report.report.stack.clone().expect("a stack");
    let place = stack.lines().next().and_then(|line| line.strip_prefix("at ")).expect("a place");
    let (module, offset) = place.split_once("+0x").unwrap_or_else(|| panic!("{stack}"));
    assert!(usize::from_str_radix(offset, 16).is_ok_and(|offset| offset > 0), "{stack}");
    module.into()
}

/// One report about `code`, and the ending the system gives such a crash.
fn check(way: &str, code: &str, end: u32) -> KeptReport {
    let (status, reports) = after(way);
    assert_eq!(reports.len(), 1, "{way}: ended with {status}");
    assert_eq!(ending(status), end, "{way}");
    assert_eq!(ending(without_us(way)), end, "{way}: the ending changed");
    let report = reports.into_iter().next().expect("a report");
    assert_eq!(report.report.kind, ReportKind::Crash);
    let message = &report.report.message;
    assert!(message.ends_with(&format!("({code})")), "{message}");
    let text = serde_json::to_string(&report).expect("JSON");
    println!("{way}: {text}");
    assert!(text.contains(env!("CARGO_PKG_VERSION")));
    // The folder of this program holds the name of the account.
    for private in ["target", "deps", "/home", "/Users", "\\\\"] {
        assert!(!text.contains(private), "{private} in {text}");
    }
    report
}

/// The file name of this test program.
fn own_module() -> String {
    let exe = std::env::current_exe().expect("this program");
    exe.file_name().expect("a name").to_string_lossy().into_owned()
}

#[cfg(windows)]
mod codes {
    pub const ADDRESS: (&str, u32) = ("0xc0000005", 0xc000_0005);
    pub const INSTRUCTION: (&str, u32) = ("0xc000001d", 0xc000_001d);
    pub const STACK: (&str, u32) = ("0xc00000fd", 0xc000_00fd);
    /// `abort()` ends with a fast fail.
    pub const ABORT: (&str, u32) = ("SIGABRT", 0xc000_0409);
}
#[cfg(unix)]
mod codes {
    pub const ADDRESS: (&str, u32) = ("SIGSEGV", libc::SIGSEGV as u32);
    pub const INSTRUCTION: (&str, u32) = ("SIGILL", libc::SIGILL as u32);
    /// Rust says that the stack is full and aborts.
    #[cfg(target_os = "macos")]
    pub const STACK: (&str, u32) = ("SIGBUS-stack", libc::SIGABRT as u32);
    #[cfg(target_os = "linux")]
    pub const STACK: (&str, u32) = ("SIGSEGV-stack", libc::SIGABRT as u32);
    pub const ABORT: (&str, u32) = ("SIGABRT", libc::SIGABRT as u32);
}

#[test]
fn a_bad_address_leaves_a_note() {
    let report = check("address", codes::ADDRESS.0, codes::ADDRESS.1);
    let message = format!("The app crashed: access violation ({})", codes::ADDRESS.0);
    assert_eq!(report.report.message, message);
    assert_eq!(module_of(&report), own_module());
    assert!(report.report.stack.as_deref().is_some_and(|stack| stack.ends_with("\nthread main")));
}

#[test]
fn an_illegal_instruction_leaves_a_note() {
    let report = check("instruction", codes::INSTRUCTION.0, codes::INSTRUCTION.1);
    assert_eq!(module_of(&report), own_module());
}

#[test]
fn a_full_stack_leaves_a_note() {
    let report = check("stack", codes::STACK.0, codes::STACK.1);
    assert!(report.report.message.contains("stack overflow"), "{}", report.report.message);
}

#[test]
fn an_abort_in_c_leaves_a_note() {
    check("abort", codes::ABORT.0, codes::ABORT.1);
}

#[test]
fn a_crash_on_another_thread_says_so() {
    let report = check("other-thread", codes::ADDRESS.0, codes::ADDRESS.1);
    assert!(report.report.stack.as_deref().is_some_and(|stack| stack.ends_with("\nthread another")));
}

#[cfg(windows)]
#[test]
fn a_damaged_heap_leaves_a_note() {
    let report = check("heap", "0xc0000374", 0xc000_0374);
    assert!(report.report.message.contains("damaged heap"));
}

#[test]
fn a_normal_quit_is_no_crash() {
    for way in ["quit", "return"] {
        let (status, reports) = after(way);
        assert!(status.success(), "{way}");
        assert!(reports.is_empty(), "{way}");
    }
}

#[test]
fn with_reports_switched_off_nothing_is_written() {
    let (status, reports) = after("off");
    assert_eq!(ending(status), codes::ADDRESS.1);
    assert!(reports.is_empty());
}

/// Kills a child that runs, and takes what it left.
fn after_kill(kill: impl FnOnce(&mut Child)) -> Vec<KeptReport> {
    let folder = tempfile::tempdir().expect("a folder");
    let mut child = start("wait", folder.path());
    wait_until("the child runs", || folder.path().join(READY_FILE).exists());
    // It still runs: its file stays.
    assert!(take(folder.path()).is_empty());
    assert_eq!(note_files(folder.path()), 1);
    kill(&mut child);
    assert!(!child.wait().expect("an exit code").success());
    let mut reports = Vec::new();
    wait_until("the file is free", || {
        reports.extend(take(folder.path()));
        note_files(folder.path()) == 0
    });
    reports
}

#[test]
fn a_kill_is_no_crash() {
    assert!(after_kill(|child| child.kill().expect("killed")).is_empty());
}

#[cfg(unix)]
#[test]
fn a_signal_from_another_process_is_no_crash() {
    for signal in [libc::SIGTERM, libc::SIGABRT] {
        // SAFETY: a signal to our own child.
        let left = after_kill(|child| unsafe {
            assert_eq!(libc::kill(child.id() as libc::pid_t, signal), 0);
        });
        assert!(left.is_empty(), "signal {signal}");
    }
}

#[test]
fn a_note_that_is_not_whole_says_nothing() {
    let now = SystemTime::now();
    let whole = "app 2.0.25\nos Windows\ncode 0xc0000005\nthread main\n";
    assert!(report(whole, now).is_some());
    for part in ["", "app 2.0.25\nos Windows\n", &whole[..whole.len() - 1], "\0\0\0\0", "\0\0\n"] {
        assert!(report(part, now).is_none(), "{part:?}");
    }
}

#[test]
fn a_note_without_a_place_is_still_a_report() {
    let note = "app 2.0.25\nos Windows\ncode 0xc0000005\nthread another\nmodule a.dll\noff";
    let report = report(note, SystemTime::now()).expect("a report").report;
    assert_eq!(report.stack.as_deref(), Some("at an unknown place\nthread another"));
}

#[test]
fn a_module_name_a_person_could_have_chosen_is_left_out() {
    for (name, kept) in [
        ("ntdll.dll", "ntdll.dll"),
        ("libstdc++.so.6", "libstdc++.so.6"),
        ("My film tool.dll", "another-module"),
        ("someone@example.com.dll", "another-module"),
        ("", "another-module"),
    ] {
        assert_eq!(module_name(name), kept);
    }
}

#[cfg(target_os = "linux")]
#[test]
fn the_list_of_linux_gives_the_file_and_the_offset() {
    let list = b"5500-5600 r--p 00000000 08:01 1 /opt/app\n\
        5600-5700 r-xp 00000100 08:01 1 /opt/app\n\
        5700-5800 rw-p 00000000 00:00 0 [heap]\n\
        7f00-8000 r--p 00000000 08:01 2 /home/a person/libx.so\n\
        8000-9000 r-xp 00000100 08:01 2 /home/a person/libx.so\n";
    let mut search = maps::Search::new();
    for (address, place) in [
        (0x5610, Some(("app".to_string(), 0x110))),
        (0x8123, Some(("libx.so".to_string(), 0x223))),
        (0x5710, None),
        (0xa000, None),
    ] {
        search.begin(address);
        // In pieces, as the system gives it.
        let found = list.chunks(7).find_map(|piece| search.read(piece));
        assert_eq!(found.map(|place| place.parts()), place, "{address:#x}");
    }
}
