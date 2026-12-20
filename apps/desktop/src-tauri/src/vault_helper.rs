//! The vault key on macOS goes through Backstage Keychain (#150).
//!
//! macOS asks for the login password when a program that is not on a keychain
//! item's partition list reads the item. Backstage is signed with its own
//! certificate, which has no Apple Team ID, so the list names the exact build
//! (its cdhash): after every update the app was a stranger to the item it had
//! made. The helper in `Contents/Helpers` is the same signed binary in every
//! release (`macos/keychain-helper`), so the item it owns stays readable after
//! an update with nothing asking.
//!
//! The first start after an update from 2.0.20 or older reads the key from the
//! item the app made itself, which asks once; the key is then copied to the
//! helper's item, and that item is the one read from then on. The old item is
//! left as it is. Builds without the helper (`tauri dev`) or not signed with
//! the Backstage certificate (the helper refuses them) keep using the app's
//! own item.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// File name of the helper in `Backstage.app/Contents/Helpers`.
const HELPER_NAME: &str = "Backstage Keychain";

/// What one run of the helper came to.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Outcome {
    /// The secret (`get`), or nothing (`set`).
    Done(Vec<u8>),
    /// The helper has no such item.
    NotFound,
    /// No helper in this build, or it does not serve this build: the app's
    /// own item is used.
    Unavailable(String),
    /// The keychain failed or the user said no. Never "no key".
    Failed(String),
}

/// Reads the helper's exit code (`macos/keychain-helper/main.c`): 0 done,
/// 3 no such item, 4 the caller is not Backstage, anything else a failure.
fn outcome(code: Option<i32>, stdout: &[u8], stderr: &[u8]) -> Outcome {
    let reason = String::from_utf8_lossy(stderr).trim().to_string();
    match code {
        Some(0) => match decode_hex(String::from_utf8_lossy(stdout).trim()) {
            Some(bytes) => Outcome::Done(bytes),
            None => Outcome::Failed("Backstage Keychain answered with something other than hex".into()),
        },
        Some(3) => Outcome::NotFound,
        Some(4) => Outcome::Unavailable(reason),
        Some(code) => Outcome::Failed(format!("Backstage Keychain failed (exit {code}): {reason}")),
        None => Outcome::Failed(format!("Backstage Keychain was stopped: {reason}")),
    }
}

fn encode_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn decode_hex(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 || !text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).ok())
        .collect()
}

/// `Contents/MacOS/<app>` to `Contents/Helpers/Backstage Keychain`, when it is there.
fn helper_beside(exe: &Path) -> Option<PathBuf> {
    let path = exe.parent()?.parent()?.join("Helpers").join(HELPER_NAME);
    path.is_file().then_some(path)
}

/// Runs the helper once: `get` prints the secret, `set` reads it on stdin.
fn run_helper(helper: &Path, verb: &str, service: &str, account: &str, secret: Option<&[u8]>) -> Outcome {
    let spawned = Command::new(helper)
        .args([verb, service, account])
        .stdin(if secret.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => return Outcome::Unavailable(format!("Backstage Keychain did not start: {error}")),
    };
    if let (Some(secret), Some(mut stdin)) = (secret, child.stdin.take()) {
        // Dropping `stdin` at the end of this block closes it.
        if let Err(error) = writeln!(stdin, "{}", encode_hex(secret)) {
            let _ = child.kill();
            let _ = child.wait();
            return Outcome::Failed(format!("Backstage Keychain did not take the key: {error}"));
        }
    }
    match child.wait_with_output() {
        Ok(output) => outcome(output.status.code(), &output.stdout, &output.stderr),
        Err(error) => Outcome::Failed(format!("Backstage Keychain did not answer: {error}")),
    }
}

/// Reads the key from the helper's item. When the helper has none yet, the
/// app's own item (2.0.20 and older) is read, which can ask the user once,
/// and its key is copied to the helper's item. A failed copy is only
/// reported: the key is still used, and the next start copies it again.
fn read_key(
    helper_get: impl Fn() -> Outcome,
    helper_set: impl Fn(&[u8]) -> Outcome,
    own_read: &dyn Fn() -> Result<Option<Vec<u8>>, String>,
) -> Result<Option<Vec<u8>>, String> {
    match helper_get() {
        Outcome::Done(key) => Ok(Some(key)),
        Outcome::Failed(reason) => Err(reason),
        Outcome::Unavailable(reason) => {
            eprintln!("[secure-storage] keychain helper not used: {reason}");
            own_read()
        }
        Outcome::NotFound => {
            let Some(key) = own_read()? else {
                return Ok(None);
            };
            let copied = match helper_set(&key) {
                Outcome::Done(_) => helper_get(),
                other => other,
            };
            match copied {
                Outcome::Done(stored) if stored == key => {}
                Outcome::Done(_) => eprintln!("[secure-storage] the keychain helper read back another key"),
                other => eprintln!("[secure-storage] key not copied to the keychain helper: {other:?}"),
            }
            Ok(Some(key))
        }
    }
}

/// Saves the key in the helper's item, or in the app's own item when the
/// helper does not serve this build.
fn write_key(helper_set: Outcome, own_write: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    match helper_set {
        Outcome::Done(_) => Ok(()),
        Outcome::Unavailable(reason) => {
            eprintln!("[secure-storage] keychain helper not used: {reason}");
            own_write()
        }
        Outcome::NotFound => Err("Backstage Keychain did not save the key".into()),
        Outcome::Failed(reason) => Err(reason),
    }
}

/// The helper's item for one storage folder: service `app_name`, account
/// `vault-key-<sha256 of the folder path>` (the app's own item is
/// `encryption-key-<same hash>`).
pub(crate) struct HelperItem {
    helper: Option<PathBuf>,
    service: String,
    account: String,
}

impl HelperItem {
    pub(crate) fn new(app_name: &str, directory: &Path) -> Self {
        let identity = format!("{:x}", Sha256::digest(directory.to_string_lossy().as_bytes()));
        Self {
            helper: std::env::current_exe().ok().as_deref().and_then(helper_beside),
            service: app_name.to_string(),
            account: format!("vault-key-{identity}"),
        }
    }

    fn run(&self, verb: &str, secret: Option<&[u8]>) -> Outcome {
        match &self.helper {
            Some(helper) => run_helper(helper, verb, &self.service, &self.account, secret),
            None => Outcome::Unavailable("this build has no Backstage Keychain".into()),
        }
    }

    pub(crate) fn read(
        &self,
        own_read: &dyn Fn() -> Result<Option<Vec<u8>>, String>,
    ) -> Result<Option<Vec<u8>>, String> {
        read_key(|| self.run("get", None), |key| self.run("set", Some(key)), own_read)
    }

    pub(crate) fn write(&self, key: &[u8], own_write: &dyn Fn(&[u8]) -> Result<(), String>) -> Result<(), String> {
        write_key(self.run("set", Some(key)), || own_write(key))
    }
}

#[cfg(test)]
#[path = "vault_helper_tests.rs"]
mod tests;
