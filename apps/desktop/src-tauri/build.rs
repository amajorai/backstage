//! Tauri build step, plus the telemetry keys the Rust side sends with.
//!
//! Analytics and logs leave the app through Rust (see `src/telemetry`), so the
//! PostHog key and Axiom token must be compiled into the binary instead of the
//! page bundle. They are read from the same variables Vite used before, from
//! the process environment first and then from the `.env` files in
//! `apps/desktop`, in Vite's order. They are passed on as `BACKSTAGE_*`
//! compile-time variables and are never printed.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// The page variable each compile-time variable is read from.
const TELEMETRY_VARS: &[(&str, &str)] = &[
    ("VITE_POSTHOG_KEY", "BACKSTAGE_POSTHOG_KEY"),
    ("VITE_POSTHOG_HOST", "BACKSTAGE_POSTHOG_HOST"),
    ("VITE_AXIOM_TOKEN", "BACKSTAGE_AXIOM_TOKEN"),
    ("VITE_AXIOM_DATASET", "BACKSTAGE_AXIOM_DATASET"),
];

/// Vite's file order for a mode; later files win.
fn env_files(dir: &Path, mode: &str) -> Vec<PathBuf> {
    [
        ".env".to_string(),
        ".env.local".to_string(),
        format!(".env.{mode}"),
        format!(".env.{mode}.local"),
    ]
    .into_iter()
    .map(|name| dir.join(name))
    .collect()
}

/// One `KEY=value` line, with an optional `export ` and matching quotes.
fn parse_line(line: &str) -> Option<(&str, &str)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let line = line.strip_prefix("export ").unwrap_or(line);
    let (key, value) = line.split_once('=')?;
    let value = value.trim();
    let unquoted = ['"', '\'', '`'].iter().find_map(|quote| {
        value
            .strip_prefix(*quote)
            .and_then(|rest| rest.strip_suffix(*quote))
    });
    let value = match unquoted {
        Some(inner) => inner,
        None => value.split(" #").next().unwrap_or(value).trim(),
    };
    Some((key.trim(), value))
}

fn read_env_files(files: &[PathBuf]) -> HashMap<String, String> {
    let mut values = HashMap::new();
    for file in files {
        let Ok(text) = std::fs::read_to_string(file) else {
            continue;
        };
        println!("cargo:rerun-if-changed={}", file.display());
        for (key, value) in text.lines().filter_map(parse_line) {
            if TELEMETRY_VARS.iter().any(|(source, _)| *source == key) {
                values.insert(key.to_string(), value.to_string());
            }
        }
    }
    values
}

fn pass_telemetry_keys() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    let desktop = Path::new(&manifest).join("..");
    let mode = match std::env::var("PROFILE").as_deref() {
        Ok("debug") => "development",
        _ => "production",
    };
    let from_files = read_env_files(&env_files(&desktop, mode));
    for (source, target) in TELEMETRY_VARS {
        println!("cargo:rerun-if-env-changed={source}");
        let value = std::env::var(source)
            .ok()
            .or_else(|| from_files.get(*source).cloned());
        let Some(value) = value.filter(|text| !text.trim().is_empty()) else {
            continue;
        };
        if value.chars().any(char::is_control) {
            continue;
        }
        println!("cargo:rustc-env={target}={value}");
    }
}

fn main() {
    pass_telemetry_keys();
    tauri_build::build()
}
