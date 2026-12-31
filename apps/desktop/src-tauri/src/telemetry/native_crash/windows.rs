//! The crash handler on Windows: the filter for exceptions nobody handled,
//! and the signal of `abort()` in the C runtime.
//!
//! The filter runs only when the process is about to end, after every other
//! handler, and then hands on to the filter before it. So Windows Error
//! Reporting and the exit code stay as they are. Rust keeps 20 KB of stack
//! free on its threads for a stack overflow; this uses about 1 KB of it.
//!
//! A damaged heap never gets to the filter, so a handler that sees every
//! exception first looks for that one only.

use std::cell::UnsafeCell;
use std::ffi::c_void;
use std::sync::OnceLock;

use windows::Win32::Foundation::{HANDLE, NTSTATUS, UNICODE_STRING};
use windows::Win32::System::Diagnostics::Debug::{
    AddVectoredExceptionHandler, SetUnhandledExceptionFilter, EXCEPTION_CONTINUE_SEARCH,
    EXCEPTION_POINTERS, LPTOP_LEVEL_EXCEPTION_FILTER,
};
use windows::Win32::System::Memory::{VirtualQuery, MEMORY_BASIC_INFORMATION, MEM_IMAGE};
use windows::Win32::System::Threading::{GetCurrentProcess, GetCurrentThreadId, Sleep};

use super::handler::{write_note, Place};

/// The kind of question that asks for the file behind a piece of memory
/// (`MemoryMappedFilenameInformation`).
const MAPPED_FILE_NAME: u32 = 2;
/// 4 KB: the longest answer, a path, is rarely over 300 bytes.
const NAME_WORDS: usize = 512;

/// `STATUS_HEAP_CORRUPTION`: the process always ends after it.
const HEAP_CORRUPTION: u32 = 0xc000_0374;

const SIGABRT: i32 = 22;
const SIG_DFL: usize = 0;
const SIG_IGN: usize = 1;
const SIG_ERR: usize = usize::MAX;

#[link(name = "ntdll", kind = "raw-dylib")]
extern "system" {
    // The documented calls for this (`GetModuleFileNameW`,
    // `GetMappedFileNameW`) take the loader's lock or memory from the heap.
    fn NtQueryVirtualMemory(
        process: HANDLE,
        address: *const c_void,
        kind: u32,
        answer: *mut c_void,
        size: usize,
        needed: *mut usize,
    ) -> NTSTATUS;
}

extern "C" {
    /// From the C runtime Rust links to on Windows.
    fn signal(signal: i32, handler: usize) -> usize;
}

/// Memory for the answer, so it does not take the last of a full stack.
struct NameSpace(UnsafeCell<[u64; NAME_WORDS]>);

// SAFETY: `write_note` calls `place` on one thread, once.
unsafe impl Sync for NameSpace {}

static NAME_SPACE: NameSpace = NameSpace(UnsafeCell::new([0; NAME_WORDS]));
static FILTER_BEFORE: OnceLock<LPTOP_LEVEL_EXCEPTION_FILTER> = OnceLock::new();
static ABORT_BEFORE: OnceLock<usize> = OnceLock::new();

pub(super) fn thread_id() -> u64 {
    // SAFETY: no arguments, cannot fail.
    u64::from(unsafe { GetCurrentThreadId() })
}

pub(super) fn wait_a_moment() {
    // SAFETY: only waits.
    unsafe { Sleep(1) };
}

/// The module `address` is in. Two questions to the kernel, no locks.
fn place(address: *const c_void) -> Option<Place> {
    let mut about = MEMORY_BASIC_INFORMATION::default();
    let size = size_of::<MEMORY_BASIC_INFORMATION>();
    // SAFETY: the answer goes into `about`, of the size given.
    let filled = unsafe { VirtualQuery(Some(address), &mut about, size) };
    if filled != size || about.Type != MEM_IMAGE {
        return None;
    }
    let base = about.AllocationBase;
    let space = NAME_SPACE.0.get();
    let mut needed = 0;
    // SAFETY: the answer goes into the static space, of the size given, which
    // only this thread uses.
    let status = unsafe {
        NtQueryVirtualMemory(
            GetCurrentProcess(),
            base,
            MAPPED_FILE_NAME,
            space.cast(),
            size_of::<[u64; NAME_WORDS]>(),
            &mut needed,
        )
    };
    if status.is_err() {
        return None;
    }
    // SAFETY: a good answer starts with a UNICODE_STRING, and its text
    // follows in the same space.
    let name = unsafe {
        let name = &*space.cast::<UNICODE_STRING>();
        if name.Buffer.is_null() {
            return None;
        }
        std::slice::from_raw_parts(name.Buffer.0, usize::from(name.Length) / 2)
    };
    let letters = name.iter().map(|unit| u8::try_from(*unit).unwrap_or(b'?'));
    Some(Place::new(letters, address as usize - base as usize))
}

/// Writes the note for an exception, when `is_ours` takes its code.
///
/// # Safety
/// `info` is what Windows gave a handler that has not returned yet.
unsafe fn note_exception(info: *const EXCEPTION_POINTERS, is_ours: fn(u32) -> bool) {
    // SAFETY: both pointers live as long as the handler, or are null.
    let record = unsafe { info.as_ref().and_then(|info| info.ExceptionRecord.as_ref()) };
    if let Some(record) = record {
        let code = record.ExceptionCode.0 as u32;
        if is_ours(code) {
            let find = || place(record.ExceptionAddress);
            write_note(thread_id(), format_args!("{code:#010x}"), find);
        }
    }
}

unsafe extern "system" fn on_unhandled(info: *const EXCEPTION_POINTERS) -> i32 {
    // SAFETY: Windows calls this with the exception.
    unsafe { note_exception(info, |_| true) };
    match FILTER_BEFORE.get() {
        // SAFETY: what Windows gave as the filter before, with its argument.
        Some(Some(before)) => unsafe { before(info) },
        _ => EXCEPTION_CONTINUE_SEARCH,
    }
}

/// Sees every exception, also the ones that are handled later.
unsafe extern "system" fn on_any(info: *mut EXCEPTION_POINTERS) -> i32 {
    // SAFETY: Windows calls this with the exception.
    unsafe { note_exception(info, |code| code == HEAP_CORRUPTION) };
    EXCEPTION_CONTINUE_SEARCH
}

/// `abort()` ends the process by itself after this returns.
unsafe extern "C" fn on_abort(number: i32) {
    write_note(thread_id(), format_args!("SIGABRT"), || None);
    if let Some(before) = ABORT_BEFORE.get().filter(|before| **before != 0) {
        // SAFETY: a handler the C runtime gave back, with its argument.
        unsafe { std::mem::transmute::<usize, unsafe extern "C" fn(i32)>(*before)(number) };
    }
}

pub(super) fn install() {
    // SAFETY: the handlers have the form the system asks for and live as
    // long as the process.
    unsafe {
        let _ = FILTER_BEFORE.set(SetUnhandledExceptionFilter(Some(on_unhandled)));
        AddVectoredExceptionHandler(1, Some(on_any));
        let before = signal(SIGABRT, on_abort as *const () as usize);
        let called = !matches!(before, SIG_DFL | SIG_IGN | SIG_ERR);
        let _ = ABORT_BEFORE.set(if called { before } else { 0 });
    }
}
