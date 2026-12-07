//! The font families installed on this computer, for the editor's font
//! picker. The webview's own way, `queryLocalFonts`, makes the browser ask
//! the user for permission and does not exist in WKWebView (macOS), so the
//! app lists the families from Rust instead: DirectWrite on Windows
//! (`system_fonts_directwrite`), fontdb on macOS and Linux
//! (`system_fonts_fontdb`).
//!
//! Read-only: the commands take no arguments and answer family names only,
//! never a file path. The first `list_system_fonts` reads the fonts on a
//! blocking thread; every later call answers from memory.
//! `refresh_system_fonts` reads them again, for a font installed while the
//! app runs (the picker's refresh button).

use tokio::sync::Mutex;

#[cfg(target_os = "windows")]
#[path = "system_fonts_directwrite.rs"]
mod platform;
#[cfg(not(target_os = "windows"))]
#[path = "system_fonts_fontdb.rs"]
mod platform;

/// The families of the last read. The lock is held through a read, so two
/// calls at once share one read instead of running two.
static FAMILIES: Mutex<Option<Vec<String>>> = Mutex::const_new(None);

/// The installed font families: deduplicated ignoring case, sorted ignoring
/// case. Read once per run, then answered from memory.
#[tauri::command]
pub async fn list_system_fonts() -> Result<Vec<String>, String> {
    let mut cached = FAMILIES.lock().await;
    if let Some(families) = cached.as_ref() {
        return Ok(families.clone());
    }
    let families = read_families().await?;
    *cached = Some(families.clone());
    Ok(families)
}

/// Reads the installed fonts again and answers the new list.
#[tauri::command]
pub async fn refresh_system_fonts() -> Result<Vec<String>, String> {
    let mut cached = FAMILIES.lock().await;
    let families = read_families().await?;
    *cached = Some(families.clone());
    Ok(families)
}

async fn read_families() -> Result<Vec<String>, String> {
    let names = tauri::async_runtime::spawn_blocking(platform::installed_family_names)
        .await
        .map_err(|_| "The installed fonts could not be read".to_string())??;
    Ok(family_list(names.iter().map(String::as_str)))
}

/// The names a canvas `ctx.font` and the picker can use: trimmed, without
/// empty names, hidden system families (".SF NS" on macOS, which no page
/// may name) and names with a double quote or a control character (the app
/// writes a family as `"name"` into CSS and `ctx.font`). One entry per
/// family ignoring case (CSS matches family names ignoring case), sorted
/// ignoring case.
pub(crate) fn family_list<'a>(names: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut families: Vec<(String, String)> = names
        .into_iter()
        .map(str::trim)
        .filter(|name| is_usable_family(name))
        .map(|name| (name.to_lowercase(), name.to_owned()))
        .collect();
    families.sort();
    families.dedup_by(|later, kept| later.0 == kept.0);
    families.into_iter().map(|(_, name)| name).collect()
}

fn is_usable_family(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.chars().any(|c| c == '"' || c.is_control())
}

#[cfg(test)]
mod tests {
    use super::family_list;

    #[test]
    fn dedupes_and_sorts_ignoring_case() {
        let faces = [
            "Segoe UI",
            "arial",
            "Arial",
            "Bahnschrift",
            "Segoe UI",
            "Arial",
            "Zapfino",
            "bahnschrift",
            "Consolas",
        ];
        assert_eq!(family_list(faces), ["Arial", "Bahnschrift", "Consolas", "Segoe UI", "Zapfino"]);
    }

    #[test]
    fn keeps_the_same_entry_whatever_the_face_order() {
        let forward = family_list(["Inter", "inter", "INTER"]);
        let backward = family_list(["INTER", "inter", "Inter"]);
        assert_eq!(forward, backward);
        assert_eq!(forward.len(), 1);
    }

    #[test]
    fn sorts_non_ascii_names_ignoring_case() {
        assert_eq!(
            family_list(["Écran", "zeta", "Alpha", "écran", "Ärger"]),
            ["Alpha", "zeta", "Ärger", "Écran"]
        );
    }

    #[test]
    fn drops_names_a_page_cannot_use() {
        let faces = ["", "   ", ".SF NS", ".AppleSystemUIFont", "Bad\"Quote", "Tab\tName", "  Georgia  "];
        assert_eq!(family_list(faces), ["Georgia"]);
    }

    #[test]
    fn an_empty_read_gives_an_empty_list() {
        assert!(family_list([]).is_empty());
    }

    /// The real installed fonts of the machine running the tests: some, and
    /// already in the order the picker shows.
    #[test]
    fn reads_the_installed_fonts() {
        let names = super::platform::installed_family_names().expect("installed fonts");
        let families = family_list(names.iter().map(String::as_str));
        assert!(!families.is_empty());
        assert_eq!(family_list(families.iter().map(String::as_str)), families);
    }
}
