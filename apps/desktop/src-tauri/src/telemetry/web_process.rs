//! The page of a window runs in a process of its own (WebView2, WebKit). When
//! that process dies the app goes on, with a blank window or, on Windows, an
//! error page of Edge in it.
//!
//! What ended and why is kept as a report for the next start (`report_files`).
//! The main window then loads its page again: everything the old page held is
//! gone with its process, a recording runs on in Rust and the new page takes
//! it over (`recorder-store/native-status.ts`), and a dead page cannot stop it.
//! macOS always loaded every window again (tauri's own handler, which ours
//! replaces). On Windows and Linux the capture windows are left alone.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;
use std::time::{Instant, SystemTime};

use tauri::{Webview, Wry};

use super::gate::{self, RateLimit};
use super::panic_note::{error_id, iso_time};
use super::problem_report::{KeptReport, ProblemReport, ReportKind};
use super::report_files::ReportFiles;
use super::TelemetryKind;
use crate::security::MAIN_WINDOW_LABEL;

/// Reports kept per run: the first ones are the cause of the rest.
const MAX_PER_RUN: usize = 3;
/// A page that dies each time it loads must not do so forever.
static RELOADS: RateLimit = RateLimit::new(3);
/// Where reports go. Not set in a development build, which reports nothing.
static FILES: OnceLock<ReportFiles> = OnceLock::new();

/// Which part of the web view is gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Part {
    /// The page of one window.
    Page,
    /// A frame in a page; the page itself goes on.
    #[cfg_attr(not(windows), allow(dead_code))]
    Frame,
    /// The process behind every window. Only a new start of the app helps.
    #[cfg_attr(not(windows), allow(dead_code))]
    Browser,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct End {
    part: Part,
    reason: String,
    /// Somebody ended the process on purpose (the Task Manager, a sign-out).
    was_killed: bool,
}

/// A window as a report names it. The app has these three.
fn window_kind(label: &str) -> &'static str {
    use crate::studio::capture_windows::{HUD_LABEL, OVERLAY_LABEL};
    match label {
        MAIN_WINDOW_LABEL => "main",
        HUD_LABEL => "capture-hud",
        OVERLAY_LABEL => "capture-overlay",
        _ => "other",
    }
}

fn report(label: &str, end: &End, now: SystemTime) -> KeptReport {
    let window = window_kind(label);
    let what = match end.part {
        Part::Page => format!("The page of the window {window}"),
        Part::Frame => format!("A frame in the window {window}"),
        Part::Browser => "The web view of all windows".into(),
    };
    KeptReport::new(ProblemReport {
        error_id: error_id(now),
        kind: ReportKind::Crash,
        log: None,
        message: format!("{what} ended: {}", end.reason),
        occurred_at: iso_time(now),
        page: (end.part != Part::Browser).then(|| window.to_string()),
        stack: None,
        steps: Vec::new(),
    })
}

/// Whether the window gets its page again.
fn loads_again(label: &str, part: Part) -> bool {
    part == Part::Page && (cfg!(target_os = "macos") || label == MAIN_WINDOW_LABEL)
}

/// Every window tells about the one process behind them all; once is enough.
fn is_first(part: Part) -> bool {
    static BROWSER_ENDS: AtomicUsize = AtomicUsize::new(0);
    part != Part::Browser || BROWSER_ENDS.fetch_add(1, Ordering::SeqCst) == 0
}

fn keep(label: &str, end: &End) {
    static KEPT: AtomicUsize = AtomicUsize::new(0);
    let Some(files) = FILES.get() else {
        return;
    };
    if end.was_killed
        || !is_first(end.part)
        || gate::switch(TelemetryKind::Logging).is_known_off()
        || KEPT.fetch_add(1, Ordering::SeqCst) >= MAX_PER_RUN
    {
        return;
    }
    let _ = files.keep(&report(label, end, SystemTime::now()));
}

/// Called on the main thread, inside the web view's own event.
fn on_end(webview: &Webview<Wry>, end: End) {
    let webview = webview.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let label = webview.label();
        keep(label, &end);
        if loads_again(label, end.part) && RELOADS.allow(Instant::now()) {
            let _ = webview.reload();
        }
    });
}

/// Keeps reports from now on.
pub(super) fn keep_in(files: ReportFiles) {
    let _ = FILES.set(files);
}

/// Listens in every window the app makes.
pub fn watch(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    #[cfg(target_os = "macos")]
    let builder = builder.on_web_content_process_terminate(|webview| {
        // WebKit does not say why, also not after a kill.
        let reason = "macOS gives no reason".into();
        on_end(webview, End { part: Part::Page, reason, was_killed: false });
    });
    #[cfg(any(windows, target_os = "linux"))]
    let builder = builder.plugin(
        tauri::plugin::Builder::<Wry, ()>::new("web-process")
            .on_webview_ready(|webview| {
                let for_events = webview.clone();
                let _ = webview.with_webview(move |platform| system::listen(&platform, for_events));
            })
            .build(),
    );
    builder
}

#[cfg(windows)]
mod system {
    use tauri::{webview::PlatformWebview, Webview, Wry};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::Interface;

    use super::{on_end, End, Part};

    /// Exit codes Chromium counts as a kill: by the Task Manager, by a
    /// debugger, and by the end of the session.
    const KILLED: [u32; 3] = [1, 0x4001_0004, 0xc000_013a];

    /// `None` for what is no end of a page: one that hangs and may come back,
    /// and the helpers (GPU, sound) the web view starts again by itself.
    pub(super) fn end(
        kind: COREWEBVIEW2_PROCESS_FAILED_KIND,
        why: COREWEBVIEW2_PROCESS_FAILED_REASON,
        code: i32,
    ) -> Option<End> {
        let part = match kind {
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => Part::Page,
            COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED => Part::Frame,
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => Part::Browser,
            _ => return None,
        };
        let words = match why {
            COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED => "crashed",
            COREWEBVIEW2_PROCESS_FAILED_REASON_LAUNCH_FAILED => "could not start",
            COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY => "out of memory",
            COREWEBVIEW2_PROCESS_FAILED_REASON_PROFILE_DELETED => "its data folder was deleted",
            COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED => "was ended",
            COREWEBVIEW2_PROCESS_FAILED_REASON_UNRESPONSIVE => "did not respond",
            _ => "unexpected",
        };
        let code = code as u32;
        Some(End {
            part,
            reason: format!("{words} ({code:#x})"),
            was_killed: why == COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED
                || KILLED.contains(&code),
        })
    }

    /// What the event says; the reason is missing before Edge 88.
    ///
    /// # Safety
    /// On the main thread, inside the event.
    unsafe fn read(args: &ICoreWebView2ProcessFailedEventArgs) -> Option<End> {
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND_UNKNOWN_PROCESS_EXITED;
        let mut why = COREWEBVIEW2_PROCESS_FAILED_REASON_UNEXPECTED;
        let mut code = 0;
        // SAFETY: each answer goes into a value of its own.
        unsafe {
            args.ProcessFailedKind(&mut kind).ok()?;
            if let Ok(more) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                let _ = more.Reason(&mut why);
                let _ = more.ExitCode(&mut code);
            }
        }
        end(kind, why, code)
    }

    pub(super) fn listen(platform: &PlatformWebview, webview: Webview<Wry>) {
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            // SAFETY: WebView2 calls this on the main thread with the event.
            if let Some(end) = args.and_then(|args| unsafe { read(&args) }) {
                on_end(&webview, end);
            }
            Ok(())
        }));
        let mut token = 0;
        // SAFETY: on the main thread, with the web view of the window. It
        // keeps the handler as long as it lives.
        unsafe {
            if let Ok(core) = platform.controller().CoreWebView2() {
                let _ = core.add_ProcessFailed(&handler, &mut token);
            }
        }
    }
}

#[cfg(target_os = "linux")]
mod system {
    use tauri::{webview::PlatformWebview, Webview, Wry};
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    use super::{on_end, End, Part};

    /// WebKit says "crashed" after a kill from outside too.
    pub(super) fn end(why: WebProcessTerminationReason) -> Option<End> {
        let reason = match why {
            WebProcessTerminationReason::Crashed => "crashed",
            WebProcessTerminationReason::ExceededMemoryLimit => "out of memory",
            // The app itself asked for it.
            WebProcessTerminationReason::TerminatedByApi => return None,
            _ => "unexpected",
        };
        Some(End { part: Part::Page, reason: reason.into(), was_killed: false })
    }

    pub(super) fn listen(platform: &PlatformWebview, webview: Webview<Wry>) {
        platform.inner().connect_web_process_terminated(move |_, why| {
            if let Some(end) = end(why) {
                on_end(&webview, end);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::studio::capture_windows::{HUD_LABEL, OVERLAY_LABEL};

    fn page_end() -> End {
        End { part: Part::Page, reason: "crashed (0xc0000005)".into(), was_killed: false }
    }

    #[test]
    fn a_report_names_the_window_and_the_reason() {
        for (label, page) in [
            (MAIN_WINDOW_LABEL, "main"),
            (HUD_LABEL, "capture-hud"),
            (OVERLAY_LABEL, "capture-overlay"),
        ] {
            let kept = report(label, &page_end(), SystemTime::now());
            assert!(kept.is_valid());
            assert_eq!(kept.report.kind, ReportKind::Crash);
            assert_eq!(kept.report.page.as_deref(), Some(page));
            assert_eq!(
                kept.report.message,
                format!("The page of the window {page} ended: crashed (0xc0000005)")
            );
        }
        let all = End { part: Part::Browser, ..page_end() };
        let kept = report(HUD_LABEL, &all, SystemTime::now());
        assert_eq!(kept.report.message, "The web view of all windows ended: crashed (0xc0000005)");
        assert_eq!(kept.report.page, None);
    }

    #[test]
    fn only_a_window_without_a_page_loads_again() {
        assert!(loads_again(MAIN_WINDOW_LABEL, Part::Page));
        // The rest of the page is alive, with work in it.
        assert!(!loads_again(MAIN_WINDOW_LABEL, Part::Frame));
        assert!(!loads_again(MAIN_WINDOW_LABEL, Part::Browser));
        assert_eq!(loads_again(HUD_LABEL, Part::Page), cfg!(target_os = "macos"));
    }

    #[test]
    fn the_end_of_the_web_view_is_told_once() {
        assert!(is_first(Part::Page) && is_first(Part::Page));
        assert!(is_first(Part::Browser));
        assert!(!is_first(Part::Browser));
    }

    #[cfg(windows)]
    #[test]
    fn webview2_says_what_ended_and_why() {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        let page = COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
        let crashed = COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED;
        assert_eq!(system::end(page, crashed, 0xc000_0005_u32 as i32), Some(page_end()));
        // A page that hangs is alive, and may hold unsaved work.
        for kind in [
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
            COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED,
            COREWEBVIEW2_PROCESS_FAILED_KIND_UTILITY_PROCESS_EXITED,
        ] {
            assert_eq!(system::end(kind, crashed, 5), None);
        }
        for (why, code, was_killed) in [
            (COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED, 7, true),
            (COREWEBVIEW2_PROCESS_FAILED_REASON_UNEXPECTED, 1, true),
            (COREWEBVIEW2_PROCESS_FAILED_REASON_UNEXPECTED, 7, false),
            (COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY, -536_870_904, false),
        ] {
            assert_eq!(system::end(page, why, code).map(|end| end.was_killed), Some(was_killed));
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn webkit_says_why_the_page_ended() {
        use webkit2gtk::WebProcessTerminationReason as Why;
        let reason = |why| system::end(why).map(|end| end.reason);
        assert_eq!(reason(Why::Crashed).as_deref(), Some("crashed"));
        assert_eq!(reason(Why::ExceededMemoryLimit).as_deref(), Some("out of memory"));
        assert_eq!(reason(Why::TerminatedByApi), None);
    }
}
