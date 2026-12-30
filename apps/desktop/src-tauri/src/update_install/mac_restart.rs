//! A restart on a Mac that keeps one icon in the Dock (#219). Tauri runs
//! `open -n` while the old process is still there (tauri-apps/tauri#16449),
//! so the Dock gives the new one an icon of its own and leaves the old icon
//! beside it. Here a small shell script waits for the end of this process and
//! then opens the app. It serves every restart: after an update, a restored
//! backup or a wipe. Can go once Tauri waits by itself.

use std::ffi::OsString;
use std::path::Path;

const SCRIPT: &str = include_str!("mac_restart.sh");

/// The arguments for `/bin/sh`. None outside an app bundle (a dev build).
/// Paths and arguments stay apart from the script's text, so nothing in them
/// is read as a command.
fn shell_args(pid: u32, exe: &Path, args: impl Iterator<Item = OsString>) -> Option<Vec<OsString>> {
    let bundle = super::mac_bundle_of(exe)?;
    let mut all: Vec<OsString> = vec![
        "-c".into(),
        SCRIPT.into(),
        "backstage-restart".into(),
        pid.to_string().into(),
        exe.into(),
        bundle.into(),
    ];
    all.extend(args);
    Some(all)
}

/// Starts the script. In a process group of its own, or macOS ends it
/// together with the app.
#[cfg(target_os = "macos")]
fn start_script() -> bool {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let Some(args) = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|exe| shell_args(std::process::id(), &exe, std::env::args_os().skip(1)))
    else {
        return false;
    };
    Command::new("/bin/sh")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .is_ok()
}

/// Takes over the restart at the end of the event loop. Without a running
/// script this returns, and Tauri restarts the app its own way.
#[cfg(target_os = "macos")]
pub fn on_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static RESTARTING: AtomicBool = AtomicBool::new(false);

    match event {
        tauri::RunEvent::ExitRequested { code: Some(tauri::RESTART_EXIT_CODE), .. } => {
            RESTARTING.store(true, Ordering::SeqCst);
        }
        tauri::RunEvent::Exit => {
            if RESTARTING.load(Ordering::SeqCst) && start_script() {
                app.cleanup_before_exit();
                std::process::exit(0);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_script_gets_the_process_the_bundle_and_the_arguments() {
        let exe = Path::new("/Applications/Backstage.app/Contents/MacOS/backstage");
        let args = ["--hidden", "two words"].map(OsString::from);
        let all = shell_args(42, exe, args.into_iter()).expect("a bundle");
        assert_eq!(all[0], "-c");
        assert_eq!(all[1], SCRIPT);
        // all[2] is the script's own name, $0.
        assert_eq!(all[3], "42");
        assert_eq!(all[4], exe.as_os_str());
        assert_eq!(all[5], "/Applications/Backstage.app");
        assert_eq!(all[6..], ["--hidden", "two words"]);
    }

    #[test]
    fn outside_a_bundle_tauri_restarts_the_app() {
        let exe = Path::new("/code/target/debug/backstage");
        assert_eq!(shell_args(42, exe, std::iter::empty()), None);
    }

    #[test]
    fn the_script_waits_before_it_opens_the_app() {
        let wait = SCRIPT.find("while kill -0 \"$pid\"").expect("waits for the end");
        let settle = SCRIPT.find("\nsleep 1").expect("gives the Dock time");
        let open = SCRIPT.find("/usr/bin/open -n \"$bundle\"").expect("opens the app");
        assert!(wait < settle && settle < open);
    }
}
