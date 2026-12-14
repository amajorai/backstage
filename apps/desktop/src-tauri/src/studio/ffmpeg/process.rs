//! Starting ffmpeg and reading what it prints: the base command (never a
//! shell, no console window, no `FFREPORT`), running to the end with a time
//! limit, the stderr tail for error messages and the `-progress` parser.

use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

use crate::studio::{last_lines, lock, StudioError, StudioResult};

pub(crate) fn hide_console(cmd: &mut tokio::process::Command) {
    // On Windows a console program started from a GUI app opens a console
    // window. CREATE_NO_WINDOW prevents that and leaves the pipes alone.
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StdinMode {
    /// A pipe that carries the `q` key to stop a recording. No `-nostdin`.
    Keys,
    /// A pipe that carries input data (`-i pipe:0`). Key handling is off.
    Data,
    /// No stdin at all.
    Closed,
}

fn tool_command(program: &Path) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(program);
    cmd.stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // FFREPORT would make ffmpeg write a log file into its working folder.
        .env_remove("FFREPORT")
        .kill_on_drop(true);
    hide_console(&mut cmd);
    cmd
}

/// Builds an ffmpeg command: `-hide_banner`, `-nostdin` unless stdin carries
/// keys, piped stdout and stderr, no console window on Windows, and the
/// child is killed when its handle is dropped. `ffmpeg` must be the path of
/// a `ReadyBinary`. Arguments are added by the caller one by one; nothing
/// ever goes through a shell.
pub(crate) fn ffmpeg_command(ffmpeg: &Path, stdin: StdinMode) -> tokio::process::Command {
    let mut cmd = tool_command(ffmpeg);
    cmd.arg("-hide_banner");
    match stdin {
        StdinMode::Keys => {
            cmd.stdin(Stdio::piped());
        }
        StdinMode::Data => {
            cmd.arg("-nostdin");
            cmd.stdin(Stdio::piped());
        }
        StdinMode::Closed => {
            cmd.arg("-nostdin");
            cmd.stdin(Stdio::null());
        }
    }
    cmd
}

/// Builds an ffprobe command with the same process settings and no stdin.
/// `ffprobe` must be `ReadyBinary.ffprobe`.
pub(crate) fn ffprobe_command(ffprobe: &Path) -> tokio::process::Command {
    let mut cmd = tool_command(ffprobe);
    cmd.arg("-hide_banner");
    cmd.stdin(Stdio::null());
    cmd
}

pub(crate) struct Finished {
    pub success: bool,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

/// Runs a command to its end and collects its output. On a timeout the child
/// is killed (the future that owns it is dropped, `kill_on_drop`).
pub(crate) async fn run_to_end(
    mut cmd: tokio::process::Command,
    limit: Duration,
) -> StudioResult<Finished> {
    let output = tokio::time::timeout(limit, cmd.output())
        .await
        .map_err(|_| StudioError::new("ffmpeg did not finish in time and was stopped."))?
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    Ok(Finished {
        success: output.status.success(),
        stdout: output.stdout,
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Reads lines from a child pipe without failing on bytes that are not
/// UTF-8 (a failed read would stop draining the pipe and block ffmpeg).
pub(crate) async fn read_lines_lossy<R, F>(reader: R, mut on_line: F)
where
    R: AsyncRead + Unpin,
    F: FnMut(&str),
{
    let mut reader = BufReader::new(reader);
    let mut buffer: Vec<u8> = Vec::with_capacity(256);
    loop {
        buffer.clear();
        match reader.read_until(b'\n', &mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buffer);
                on_line(line.trim_end());
            }
        }
    }
}

/// The last few kilobytes of a child's stderr, for error messages.
#[derive(Clone, Default)]
pub(crate) struct StderrTail(pub(super) Arc<Mutex<String>>);

impl StderrTail {
    pub(crate) fn push_line(&self, line: &str) {
        let mut text = lock(&self.0);
        text.push_str(line);
        text.push('\n');
        if text.len() > 8192 {
            let mut cut = text.len() - 6144;
            while cut < text.len() && !text.is_char_boundary(cut) {
                cut += 1;
            }
            text.drain(..cut);
        }
    }

    pub(crate) fn last(&self, lines: usize) -> String {
        let text = lock(&self.0);
        last_lines(text.as_str(), lines)
    }
}

/// Starts a task that drains a child's stderr into `tail` until the pipe closes.
pub(crate) fn drain_stderr<R>(reader: R, tail: StderrTail)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tauri::async_runtime::spawn(async move {
        read_lines_lossy(reader, |line| tail.push_line(line)).await;
    });
}

/// One block of ffmpeg's `-progress` output (it ends with a `progress=` line).
#[derive(Clone, Debug, Default)]
pub(crate) struct ProgressBlock {
    pub frame: u64,
    /// Timestamp of the last written packet in microseconds. None while ffmpeg prints `N/A`.
    pub out_time_us: Option<i64>,
    pub drop_frames: u64,
    pub dup_frames: u64,
    /// True for the last block (`progress=end`).
    pub end: bool,
}

#[derive(Default)]
pub(crate) struct ProgressParser {
    current: ProgressBlock,
}

impl ProgressParser {
    /// Feeds one `key=value` line. Returns the block when the line closes one.
    pub(crate) fn feed(&mut self, line: &str) -> Option<ProgressBlock> {
        let (key, value) = line.trim().split_once('=')?;
        let value = value.trim();
        match key.trim() {
            "frame" => {
                if let Ok(frame) = value.parse::<u64>() {
                    self.current.frame = frame;
                }
            }
            "out_time_us" => {
                self.current.out_time_us = value.parse::<i64>().ok();
            }
            "drop_frames" => {
                if let Ok(count) = value.parse::<u64>() {
                    self.current.drop_frames = count;
                }
            }
            "dup_frames" => {
                if let Ok(count) = value.parse::<u64>() {
                    self.current.dup_frames = count;
                }
            }
            "progress" => {
                self.current.end = value == "end";
                return Some(self.current.clone());
            }
            _ => {}
        }
        None
    }
}
