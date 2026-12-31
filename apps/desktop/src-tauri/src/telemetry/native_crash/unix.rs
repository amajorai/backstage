//! The crash handler on macOS and Linux: the signals of a fault and of
//! `abort()`.
//!
//! After the note the action from before is put back and the handler returns,
//! so the fault happens again and goes the way it always went: Rust's own
//! message for a full stack, then the system's crash report and the same
//! exit signal.

use std::ffi::{c_int, c_void};
use std::mem::MaybeUninit;
use std::sync::OnceLock;

#[cfg(target_os = "macos")]
use super::images::{self as modules};
#[cfg(target_os = "linux")]
use super::maps::{self as modules};
use super::handler::write_note;

const SIGNALS: [(c_int, &str); 6] = [
    (libc::SIGSEGV, "SIGSEGV"),
    (libc::SIGBUS, "SIGBUS"),
    (libc::SIGILL, "SIGILL"),
    (libc::SIGFPE, "SIGFPE"),
    (libc::SIGABRT, "SIGABRT"),
    (libc::SIGTRAP, "SIGTRAP"),
];
/// An address this near the top of the stack is the stack that has run out.
const STACK_REACH: usize = 64 * 1024;

/// The actions before ours, in the order of `SIGNALS`.
static BEFORE: OnceLock<[libc::sigaction; SIGNALS.len()]> = OnceLock::new();

pub(super) fn thread_id() -> u64 {
    #[cfg(target_os = "macos")]
    {
        let mut id = 0;
        // SAFETY: 0 is the calling thread; the answer goes into `id`.
        unsafe { libc::pthread_threadid_np(0, &mut id) };
        id
    }
    #[cfg(target_os = "linux")]
    {
        // SAFETY: a call without arguments that cannot fail.
        unsafe { libc::syscall(libc::SYS_gettid) as u64 }
    }
}

pub(super) fn wait_a_moment() {
    let time = libc::timespec { tv_sec: 0, tv_nsec: 1_000_000 };
    // SAFETY: only waits; allowed in a signal handler.
    unsafe { libc::nanosleep(&time, std::ptr::null_mut()) };
}

/// The addresses of the instruction and of the top of the stack when the
/// signal came.
///
/// # Safety
/// `context` is what the system gave a handler with `SA_SIGINFO`.
unsafe fn registers(context: *const c_void) -> Option<(usize, usize)> {
    let context = context.cast::<libc::ucontext_t>();
    #[cfg(target_os = "macos")]
    {
        // SAFETY: the caller's promise; the machine part can be missing.
        let state = unsafe { &context.as_ref()?.uc_mcontext.as_ref()?.__ss };
        #[cfg(target_arch = "aarch64")]
        return Some((state.__pc as usize, state.__sp as usize));
        #[cfg(target_arch = "x86_64")]
        return Some((state.__rip as usize, state.__rsp as usize));
    }
    #[cfg(target_os = "linux")]
    {
        // SAFETY: the caller's promise.
        let state = unsafe { &context.as_ref()?.uc_mcontext };
        #[cfg(target_arch = "aarch64")]
        return Some((state.pc as usize, state.sp as usize));
        #[cfg(target_arch = "x86_64")]
        return Some((
            state.gregs[libc::REG_RIP as usize] as usize,
            state.gregs[libc::REG_RSP as usize] as usize,
        ));
    }
}

/// Whether another process sent the signal, as `kill` does: an end somebody
/// asked for.
fn is_from_outside(info: &libc::siginfo_t) -> bool {
    // SAFETY: only reads the sender, which the system fills in for a sent
    // signal. For a fault macOS leaves it 0 and Linux has a code above 0.
    let sender = unsafe { info.si_pid() };
    #[cfg(target_os = "linux")]
    let sent = info.si_code <= 0;
    #[cfg(target_os = "macos")]
    let sent = sender != 0;
    // SAFETY: a call without arguments that cannot fail.
    sent && sender != unsafe { libc::getpid() }
}

unsafe extern "C" fn on_signal(signal: c_int, info: *mut libc::siginfo_t, context: *mut c_void) {
    let index = SIGNALS.iter().position(|(number, _)| *number == signal);
    // SAFETY: the system gives a handler with `SA_SIGINFO` both, and they
    // live until it returns.
    let (info, registers) = unsafe { (info.as_ref(), registers(context)) };
    if let (Some(index), Some(info)) = (index, info) {
        if !is_from_outside(info) {
            // SAFETY: only reads the address of the fault.
            let address = unsafe { info.si_addr() } as usize;
            let is_fault = matches!(signal, libc::SIGSEGV | libc::SIGBUS);
            let is_stack = is_fault
                && registers.is_some_and(|(_, top)| address.abs_diff(top) < STACK_REACH);
            let more = if is_stack { "-stack" } else { "" };
            let name = SIGNALS[index].1;
            write_note(thread_id(), format_args!("{name}{more}"), || {
                registers.and_then(|(instruction, _)| modules::place(instruction))
            });
        }
    }
    // SAFETY: calls that are allowed in a signal handler, with an action the
    // system gave us. A sent signal and a breakpoint do not come again by
    // themselves; this one waits until the handler has returned.
    unsafe {
        match index.zip(BEFORE.get()) {
            Some((index, before)) => libc::sigaction(signal, &before[index], std::ptr::null_mut()),
            None => libc::sigaction(signal, &default_action(), std::ptr::null_mut()),
        };
        let comes_again = info.is_some_and(|info| info.si_code > 0)
            && !matches!(signal, libc::SIGABRT | libc::SIGTRAP);
        if !comes_again {
            libc::raise(signal);
        }
    }
}

fn default_action() -> libc::sigaction {
    // SAFETY: plain numbers; all zero is the default action with no flags.
    unsafe { MaybeUninit::zeroed().assume_init() }
}

pub(super) fn install() {
    modules::prepare();
    let mut before = [default_action(); SIGNALS.len()];
    for ((signal, _), action) in SIGNALS.iter().zip(&mut before) {
        // SAFETY: only reads the action of now.
        unsafe { libc::sigaction(*signal, std::ptr::null(), action) };
    }
    if BEFORE.set(before).is_err() {
        return;
    }
    let mut action = default_action();
    action.sa_sigaction = on_signal as *const () as usize;
    // On the thread's spare stack, so a full stack can be told too.
    action.sa_flags = libc::SA_SIGINFO | libc::SA_ONSTACK;
    for (signal, _) in SIGNALS {
        // SAFETY: the handler has the form `SA_SIGINFO` asks for.
        unsafe { libc::sigaction(signal, &action, std::ptr::null_mut()) };
    }
}
