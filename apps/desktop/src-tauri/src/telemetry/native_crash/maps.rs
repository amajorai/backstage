//! Which file on Linux an address belongs to, from the system's own list
//! `/proc/self/maps`. `dladdr` would take the loader's lock.

use std::cell::UnsafeCell;
use std::ffi::c_void;

use super::handler::{Place, Text};

/// A path is at most 4,096 bytes; the numbers before it are under 100.
const MAX_LINE_BYTES: usize = 4_300;

const PIECE_BYTES: usize = 512;

/// Looks for `address` in the list, which comes in pieces.
pub(super) struct Search {
    address: usize,
    /// Where the file of the lines now read starts in memory.
    start: usize,
    line: Text<MAX_LINE_BYTES>,
}

fn number(text: &str) -> Option<usize> {
    usize::from_str_radix(text, 16).ok()
}

impl Search {
    pub(super) const fn new() -> Self {
        Self { address: 0, start: 0, line: Text::new() }
    }

    pub(super) fn begin(&mut self, address: usize) {
        self.address = address;
        self.start = 0;
        self.line.clear();
    }

    /// The place, once the line it is in has been read.
    pub(super) fn read(&mut self, piece: &[u8]) -> Option<Place> {
        for byte in piece {
            if *byte != b'\n' {
                self.line.push(*byte);
                continue;
            }
            let found = self.look_at_line();
            self.line.clear();
            if found.is_some() {
                return found;
            }
        }
        None
    }

    /// `7f00a000-7f00b000 r-xp 00001000 08:01 1234   /usr/lib/libc.so.6`
    fn look_at_line(&mut self) -> Option<Place> {
        let line = self.line.bytes();
        let path_at = line.iter().position(|byte| *byte == b'/')?;
        let numbers = std::str::from_utf8(&line[..path_at]).ok()?;
        let mut parts = numbers.split_ascii_whitespace();
        let (from, to) = parts.next()?.split_once('-')?;
        let (from, to) = (number(from)?, number(to)?);
        if number(parts.nth(1)?)? == 0 {
            self.start = from;
        }
        if !(from..to).contains(&self.address) {
            return None;
        }
        let path = line[path_at..].iter().copied();
        Some(Place::new(path, self.address - self.start))
    }
}

/// Memory for the search, too much for the small stack of a signal handler.
struct Space(UnsafeCell<(Search, [u8; PIECE_BYTES])>);

// SAFETY: `write_note` calls `place` on one thread, once.
unsafe impl Sync for Space {}

static SPACE: Space = Space(UnsafeCell::new((Search::new(), [0; PIECE_BYTES])));

pub(super) fn prepare() {}

pub(super) fn place(address: usize) -> Option<Place> {
    // SAFETY: only this thread uses the space.
    let (search, piece) = unsafe { &mut *SPACE.0.get() };
    search.begin(address);
    // SAFETY: open, read and close are allowed in a signal handler; the
    // bytes go into `piece`, of the size given.
    unsafe {
        let file = libc::open(c"/proc/self/maps".as_ptr(), libc::O_RDONLY | libc::O_CLOEXEC);
        if file < 0 {
            return None;
        }
        let mut found = None;
        while found.is_none() {
            let count = libc::read(file, piece.as_mut_ptr().cast::<c_void>(), piece.len());
            let Some(read) = usize::try_from(count).ok().filter(|count| *count > 0) else {
                break;
            };
            found = search.read(&piece[..read]);
        }
        libc::close(file);
        found
    }
}
