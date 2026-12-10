//! Keeps the sql and store plugins on the files the app really uses, and the
//! dialog plugin off folders.
//!
//! The sql and store plugins take a path from the page and join it to an app
//! folder, so an absolute path or `..` would let the page create or overwrite
//! a file anywhere the user can write. The fs scope does not cover them.
//! `Guarded` checks each call before the plugin sees it, and
//! `block_attached_databases` stops SQL such as `ATTACH DATABASE` or
//! `VACUUM INTO` from opening a second file.
//!
//! The dialog plugin's `open` adds a picked folder to the fs and asset
//! protocol scopes whatever the folder is. Folders are picked through
//! `folder_picks::pick_folder`, which refuses one too broad to open to the
//! page, so `dialog_check` refuses `open` for a folder.

use rusqlite::ffi;
use serde_json::Value;
use std::os::raw::{c_char, c_int};
use tauri::ipc::{Invoke, InvokeBody};
use tauri::plugin::Plugin;
use tauri::webview::PageLoadPayload;
use tauri::{AppHandle, RunEvent, Runtime, Url, Webview, Window};

/// The only database the page opens (`db.ts`).
const SQL_DATABASES: &[&str] = &["sqlite:gallery.db"];

/// The only store files the page opens.
const STORE_FILES: &[&str] = &["settings.json", "license.json", "presets.json"];

/// Decides whether a plugin call may run. `Err` holds the refusal message.
pub(crate) type Check = fn(command: &str, args: &Value) -> Result<(), String>;

/// Wraps a plugin so every call from the page passes `check` first.
pub(crate) struct Guarded<P> {
    inner: P,
    check: Check,
}

pub(crate) fn guard<P>(inner: P, check: Check) -> Guarded<P> {
    Guarded { inner, check }
}

fn named_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

fn one_of(value: Option<&str>, allowed: &[&str], what: &str) -> Result<(), String> {
    match value {
        Some(value) if allowed.contains(&value) => Ok(()),
        _ => Err(format!("{what} is not one the app uses")),
    }
}

/// `load` is the only sql command that takes a path. The others name a
/// database `load` already opened.
pub(crate) fn sql_check(command: &str, args: &Value) -> Result<(), String> {
    match command {
        "load" => one_of(named_arg(args, "db"), SQL_DATABASES, "This database"),
        _ => Ok(()),
    }
}

/// `load` and `get_store` take a path. The others use a resource id.
pub(crate) fn store_check(command: &str, args: &Value) -> Result<(), String> {
    match command {
        "load" | "get_store" => one_of(named_arg(args, "path"), STORE_FILES, "This store file"),
        _ => Ok(()),
    }
}

/// `open` picks files only: a call that asks for a folder (`directory` set
/// to anything but `false`) is refused. `save` and the message dialogs pass.
pub(crate) fn dialog_check(command: &str, args: &Value) -> Result<(), String> {
    if command != "open" {
        return Ok(());
    }
    match args.get("options").and_then(|options| options.get("directory")) {
        None | Some(Value::Bool(false)) => Ok(()),
        Some(_) => Err("Folders are picked in Backstage's own folder dialog".to_string()),
    }
}

impl<R: Runtime, P: Plugin<R>> Plugin<R> for Guarded<P> {
    fn name(&self) -> &'static str {
        self.inner.name()
    }

    fn initialize(
        &mut self,
        app: &AppHandle<R>,
        config: Value,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.inner.initialize(app, config)
    }

    fn initialization_script(&self) -> Option<String> {
        self.inner.initialization_script()
    }

    fn initialization_script_2(&self) -> Option<tauri_runtime::webview::InitializationScript> {
        self.inner.initialization_script_2()
    }

    fn window_created(&mut self, window: Window<R>) {
        self.inner.window_created(window)
    }

    fn webview_created(&mut self, webview: Webview<R>) {
        self.inner.webview_created(webview)
    }

    fn on_navigation(&mut self, webview: &Webview<R>, url: &Url) -> bool {
        self.inner.on_navigation(webview, url)
    }

    fn on_page_load(&mut self, webview: &Webview<R>, payload: &PageLoadPayload<'_>) {
        self.inner.on_page_load(webview, payload)
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &RunEvent) {
        self.inner.on_event(app, event)
    }

    fn extend_api(&mut self, invoke: Invoke<R>) -> bool {
        let verdict = match invoke.message.payload() {
            InvokeBody::Json(args) => (self.check)(invoke.message.command(), args),
            InvokeBody::Raw(_) => (self.check)(invoke.message.command(), &Value::Null),
        };
        if let Err(message) = verdict {
            invoke.resolver.reject(message);
            return true;
        }
        self.inner.extend_api(invoke)
    }
}

/// Runs on every SQLite connection this process opens. With no slots for
/// attached databases, `ATTACH`, `VACUUM INTO` and `VACUUM` fail, so SQL from
/// the page can only touch the database it was opened on. Nothing in the app
/// attaches or vacuums.
unsafe extern "C" fn no_attached_databases(
    db: *mut ffi::sqlite3,
    _error: *mut *const c_char,
    _api: *const ffi::sqlite3_api_routines,
) -> c_int {
    unsafe { ffi::sqlite3_limit(db, ffi::SQLITE_LIMIT_ATTACHED, 0) };
    ffi::SQLITE_OK
}

/// Call once, before any database opens. An error means SQL from the page
/// could attach any file, so the app does not start without the limit.
pub(crate) fn block_attached_databases() -> Result<(), String> {
    // SAFETY: the callback matches the signature SQLite expects and only calls
    // `sqlite3_limit` on the connection it is given.
    let registered = unsafe { ffi::sqlite3_auto_extension(Some(no_attached_databases)) };
    if registered == ffi::SQLITE_OK {
        Ok(())
    } else {
        Err(format!("could not limit attached databases (code {registered})"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sql_opens_only_the_gallery_database() {
        assert!(sql_check("load", &json!({ "db": "sqlite:gallery.db" })).is_ok());
        for db in [
            "sqlite:../gallery.db",
            "sqlite:C:\\Users\\someone\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\x.bat",
            "sqlite:/home/someone/.bashrc",
            "sqlite:other.db",
            "sqlite:GALLERY.db",
        ] {
            assert!(sql_check("load", &json!({ "db": db })).is_err(), "{db}");
        }
        assert!(sql_check("load", &json!({})).is_err());
        assert!(sql_check("load", &Value::Null).is_err());
        assert!(sql_check("select", &json!({ "db": "sqlite:gallery.db" })).is_ok());
    }

    #[test]
    fn store_opens_only_the_app_store_files() {
        for path in STORE_FILES {
            assert!(store_check("load", &json!({ "path": path })).is_ok(), "{path}");
            assert!(store_check("get_store", &json!({ "path": path })).is_ok(), "{path}");
        }
        for path in ["../settings.json", "/home/someone/.bashrc", "C:\\x.json", "secrets.json"] {
            assert!(store_check("load", &json!({ "path": path })).is_err(), "{path}");
            assert!(store_check("get_store", &json!({ "path": path })).is_err(), "{path}");
        }
        assert!(store_check("set", &json!({ "rid": 1 })).is_ok());
    }

    #[test]
    fn the_dialog_plugin_never_picks_a_folder() {
        for options in [
            json!({ "multiple": false, "filters": [] }),
            json!({ "multiple": true, "directory": false }),
            json!({ "title": "Import a video", "directory": false }),
        ] {
            assert!(dialog_check("open", &json!({ "options": options })).is_ok(), "{options}");
        }
        for options in [
            json!({ "directory": true }),
            json!({ "directory": true, "recursive": true, "multiple": true }),
            json!({ "directory": "yes" }),
            json!({ "directory": null }),
        ] {
            assert!(dialog_check("open", &json!({ "options": options })).is_err(), "{options}");
        }
        assert!(dialog_check("save", &json!({ "options": { "defaultPath": "a.png" } })).is_ok());
        assert!(dialog_check("message", &json!({ "message": "hi" })).is_ok());
    }

    #[test]
    fn sql_cannot_attach_a_second_file() {
        block_attached_databases().expect("limit registered");
        let dir = std::env::temp_dir().join(format!("bs-attach-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = rusqlite::Connection::open(dir.join("main.db")).unwrap();
        let other = dir.join("other.db");
        let attach = format!("ATTACH DATABASE '{}' AS other", other.display());
        assert!(db.execute_batch(&attach).is_err());
        assert!(db.execute_batch("CREATE TABLE t (x); INSERT INTO t VALUES (1);").is_ok());
        assert!(!other.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
