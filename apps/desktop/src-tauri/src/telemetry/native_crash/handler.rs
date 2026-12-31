//! What runs inside a process that has just crashed.
//!
//! Any lock can be held and the heap can be broken, so nothing here takes a
//! lock or memory: the file is open, the first lines are ready, and the rest
//! is put together in a buffer that is always there. The stack is hardly used:
//! after a stack overflow only a few KB are left.

use std::cell::UnsafeCell;
use std::fmt::{self, Write as _};
use std::fs::File;
use std::io::Write as _;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::OnceLock;

const MAX_LINES_BYTES: usize = 512;
const MAX_NAME_BYTES: usize = 96;
/// How often a second crashing thread looks whether the note is written, a
/// millisecond apart.
const MAX_WAITS: u32 = 500;

/// Memory for the lines.
struct Lines(UnsafeCell<Text<MAX_LINES_BYTES>>);

// SAFETY: only the one thread in `WRITER` uses it, once.
unsafe impl Sync for Lines {}

static LINES: Lines = Lines(UnsafeCell::new(Text::new()));

/// Made before a crash, only read in one.
struct Ready {
    file: File,
    /// The lines that are known before: the app version and the system.
    head: String,
    is_off: fn() -> bool,
    main_thread: u64,
}

static READY: OnceLock<Ready> = OnceLock::new();
/// The thread that writes the note; 0 while nothing crashed.
static WRITER: AtomicU64 = AtomicU64::new(0);
static WRITTEN: AtomicBool = AtomicBool::new(false);

/// Text of a fixed size. What does not fit is left out.
pub(super) struct Text<const SIZE: usize> {
    bytes: [u8; SIZE],
    len: usize,
}

impl<const SIZE: usize> Text<SIZE> {
    pub(super) const fn new() -> Self {
        Self { bytes: [0; SIZE], len: 0 }
    }

    pub(super) fn push(&mut self, byte: u8) {
        if let Some(place) = self.bytes.get_mut(self.len) {
            *place = byte;
            self.len += 1;
        }
    }

    pub(super) fn clear(&mut self) {
        self.len = 0;
    }

    pub(super) fn bytes(&self) -> &[u8] {
        &self.bytes[..self.len]
    }
}

impl<const SIZE: usize> fmt::Write for Text<SIZE> {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        text.bytes().for_each(|byte| self.push(byte));
        Ok(())
    }
}

/// Where it happened: the file name of a program part and the offset in it.
pub(super) struct Place {
    module: Text<MAX_NAME_BYTES>,
    offset: usize,
}

impl Place {
    /// Keeps the file name of `path` only. A character that is not a plain
    /// one becomes `?`, so a name cannot start a line of its own.
    pub(super) fn new(path: impl Iterator<Item = u8>, offset: usize) -> Self {
        let mut module = Text::new();
        for byte in path {
            match byte {
                b'/' | b'\\' => module.clear(),
                b'!'..=b'~' => module.push(byte),
                _ => module.push(b'?'),
            }
        }
        Self { module, offset }
    }

    #[cfg(all(test, target_os = "linux"))]
    pub(super) fn parts(&self) -> (String, usize) {
        (String::from_utf8_lossy(self.module.bytes()).into_owned(), self.offset)
    }
}

/// Keeps what the handler needs. `false` when that was done before.
pub(super) fn prepare(file: File, head: String, is_off: fn() -> bool, main_thread: u64) -> bool {
    READY.set(Ready { file, head, is_off, main_thread }).is_ok()
}

/// Writes the note of this run, for the first thread that crashes. A second
/// one waits, because the process can end when it goes on. `find` looks up
/// the place after the first lines are on disk: when that crashes too, the
/// note is there without a place.
pub(super) fn write_note(
    thread: u64,
    code: fmt::Arguments<'_>,
    find: impl FnOnce() -> Option<Place>,
) {
    let Some(ready) = READY.get() else {
        return;
    };
    if (ready.is_off)() {
        return;
    }
    if let Err(writer) = WRITER.compare_exchange(0, thread, Ordering::SeqCst, Ordering::SeqCst) {
        let mut waits = 0;
        while writer != thread && !WRITTEN.load(Ordering::SeqCst) && waits < MAX_WAITS {
            super::system::wait_a_moment();
            waits += 1;
        }
        return;
    }
    // SAFETY: only the first thread comes here, and only once.
    let lines = unsafe { &mut *LINES.0.get() };
    let thread = if thread == ready.main_thread { "main" } else { "another" };
    let _ = write!(lines, "{}code {code}\nthread {thread}\n", ready.head);
    let _ = (&ready.file).write_all(lines.bytes());
    if let Some(place) = find() {
        lines.clear();
        let _ = lines.write_str("module ");
        place.module.bytes().iter().for_each(|byte| lines.push(*byte));
        let _ = writeln!(lines, "\noffset {:#x}", place.offset);
        let _ = (&ready.file).write_all(lines.bytes());
    }
    WRITTEN.store(true, Ordering::SeqCst);
}
