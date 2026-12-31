/// Security utilities and constants
///
/// This module provides centralized security constants and validation functions
/// to prevent common injection and overflow attacks.

pub const MAX_STORAGE_VALUE_LENGTH: usize = 8192; // 8KB limit for secrets
pub const REPEATED_CHAR_LENGTH: usize = 256; // Limit for potentially abusive repeated chars
pub const LARGE_TEST_DATA_SIZE: usize = 1024 * 1024; // 1MB test data

/// Validate user input to prevent excessive length or invalid characters
///
/// # Arguments
/// * `input` - The string input to validate
/// * `field_name` - Name of the field for error reporting
/// * `max_length` - Maximum allowed length in bytes
///
/// # Returns
/// * `Ok(())` if valid
/// * `Err(String)` if invalid
pub fn validate_user_input(input: &str, field_name: &str, max_length: usize) -> Result<(), String> {
    if input.len() > max_length {
        return Err(format!(
            "{} exceeds maximum length of {} bytes",
            field_name, max_length
        ));
    }
    
    // Basic sanity check - ensure it's not full of null bytes
    if input.contains('\0') {
         return Err(format!("{} contains null bytes", field_name));
    }

    Ok(())
}

use crate::studio::capture_windows::{HUD_LABEL, OVERLAY_LABEL};

/// Label of the one window that may call every command of the app.
pub const MAIN_WINDOW_LABEL: &str = "main";

/// Commands the capture toolbar (`capture.html#hud`) calls.
const CAPTURE_HUD_COMMANDS: &[&str] = &[
    "studio_screenshot_begin",
    "studio_screenshot_display",
    "studio_screenshot_copy",
    "studio_screenshot_delete",
    "studio_screenshot_reveal",
    "studio_hud_show",
    "studio_hud_hide",
    "studio_capture_display_previews",
];

/// Commands the selection overlay (`capture.html#overlay`) calls.
const CAPTURE_OVERLAY_COMMANDS: &[&str] = &[
    "studio_overlay_ready",
    "studio_overlay_display",
    "studio_screenshot_commit",
    "studio_screenshot_cancel",
    "studio_overlay_hide",
];

/// What both capture windows call: the report of an error in their own page.
/// `telemetry::problem_report` holds it to the Diagnostic Logging switch, a
/// fixed shape and the same limits as the main window's.
const CAPTURE_SHARED_COMMANDS: &[&str] = &["problem_report_send"];

/// Whether the window labelled `label` may call `command` at all: the main
/// window every command, the two capture windows (`studio::capture_windows`)
/// only the few their page uses, any other window none. Capture settings,
/// saved keys, agents and the bridge stay with the main window.
fn window_may_call(label: &str, command: &str) -> bool {
    match label {
        MAIN_WINDOW_LABEL => true,
        HUD_LABEL => {
            CAPTURE_HUD_COMMANDS.contains(&command) || CAPTURE_SHARED_COMMANDS.contains(&command)
        }
        OVERLAY_LABEL => {
            CAPTURE_OVERLAY_COMMANDS.contains(&command)
                || CAPTURE_SHARED_COMMANDS.contains(&command)
        }
        _ => false,
    }
}

/// The app's own windows: they may call commands, and the navigation lock
/// keeps them on the app page.
fn is_app_window(label: &str) -> bool {
    matches!(label, MAIN_WINDOW_LABEL | HUD_LABEL | OVERLAY_LABEL)
}

/// What a refused command answers. A fixed sentence, never the URL.
const REFUSED: &str = "This command is only available to the Backstage window";

/// Where this platform serves the bundled frontend: `http(s)://tauri.localhost`
/// on Windows and Android, `tauri://localhost` everywhere else.
const HTTP_APP_ORIGIN: bool = cfg!(any(windows, target_os = "android"));

/// Whether `url` is a page of the app itself: the bundled frontend of this
/// platform, or the dev server while this is a dev build.
///
/// The port counts. `http://tauri.localhost:8080` is not the app: nothing
/// serves the bundled frontend there, so the request would go to whatever
/// listens on that port of this computer.
fn is_app_url_on(
    url: &tauri::Url,
    dev_url: Option<&tauri::Url>,
    dev_build: bool,
    http_app_origin: bool,
) -> bool {
    match url.scheme() {
        "tauri" => !http_app_origin && url.host_str() == Some("localhost") && url.port().is_none(),
        "http" | "https" => {
            (http_app_origin && url.host_str() == Some("tauri.localhost") && url.port().is_none())
                || (dev_build && dev_url.is_some_and(|dev| dev.origin() == url.origin()))
        }
        _ => false,
    }
}

/// Whether the main window may load `url`.
///
/// App pages, and content the app page makes itself: an empty frame, an
/// inline document, a `data:` document, a blob of the app's own origin.
/// On macOS and Linux the check also sees frames inside the page, which is
/// why those inert kinds are listed. No web page, no file, no other scheme.
fn is_allowed_navigation_on(
    url: &tauri::Url,
    dev_url: Option<&tauri::Url>,
    dev_build: bool,
    http_app_origin: bool,
) -> bool {
    if is_app_url_on(url, dev_url, dev_build, http_app_origin) {
        return true;
    }
    match url.scheme() {
        "about" => matches!(url.as_str(), "about:blank" | "about:srcdoc"),
        "data" => true,
        "blob" => tauri::Url::parse(url.path())
            .is_ok_and(|inner| is_app_url_on(&inner, dev_url, dev_build, http_app_origin)),
        _ => false,
    }
}

/// Whether a command call comes from the app: one of the app's windows,
/// showing an app page, and (when the request names where it comes from)
/// sent by an app page. The `Origin` header is set by the webview, not by the
/// page, and is the frame that made the call, so a foreign frame inside the
/// app page is refused too. Which commands each window may call is
/// `window_may_call`.
fn is_app_call_on(
    label: &str,
    page: &tauri::Url,
    origins: &[&str],
    dev_url: Option<&tauri::Url>,
    dev_build: bool,
    http_app_origin: bool,
) -> bool {
    is_app_window(label)
        && is_app_url_on(page, dev_url, dev_build, http_app_origin)
        && origins.iter().all(|origin| {
            tauri::Url::parse(origin)
                .is_ok_and(|origin| is_app_url_on(&origin, dev_url, dev_build, http_app_origin))
        })
}

/// The call must come from a window allowed this command (the main window,
/// or a capture window for its own few) while it shows the app's own page.
///
/// Tauri checks its access list only for plugin commands (this app has no
/// app manifest), so without this check any page that ends up in a webview
/// could call every command of the app: run a local agent, read saved keys.
pub fn require_app_page<R: tauri::Runtime>(
    webview: &tauri::Webview<R>,
    command: &str,
    headers: &tauri::http::HeaderMap,
) -> Result<(), String> {
    use tauri::Manager;

    if !window_may_call(webview.label(), command) {
        return Err(REFUSED.to_string());
    }
    let page = webview.url().map_err(|_| REFUSED.to_string())?;
    let mut origins = Vec::new();
    for value in headers.get_all(tauri::http::header::ORIGIN) {
        origins.push(value.to_str().map_err(|_| REFUSED.to_string())?);
    }
    let dev_url = webview.app_handle().config().build.dev_url.clone();
    if is_app_call_on(
        webview.label(),
        &page,
        &origins,
        dev_url.as_ref(),
        tauri::is_dev(),
        HTTP_APP_ORIGIN,
    ) {
        Ok(())
    } else {
        Err(REFUSED.to_string())
    }
}

/// For a command that belongs to the main window alone (saved keys, AI
/// provider requests, agent tools), whatever `window_may_call` lists for
/// another window later. `app_page_only` has checked the page already.
pub fn require_main_window(label: &str) -> Result<(), String> {
    if label == MAIN_WINDOW_LABEL {
        Ok(())
    } else {
        Err(REFUSED.to_string())
    }
}

/// Wraps the app's command handler: every command, also one added later,
/// first passes `require_app_page`. Plugin commands do not come through
/// here; Tauri checks those against the capability files.
pub fn app_page_only(
    commands: impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if let Err(refusal) = require_app_page(
            invoke.message.webview_ref(),
            invoke.message.command(),
            invoke.message.headers(),
        ) {
            invoke.resolver.reject(refusal);
            return true;
        }
        commands(invoke)
    }
}

/// Keeps the app's windows (main and the two capture windows) on the app
/// page: a navigation to anything else is cancelled. A link meant for the
/// browser goes through the opener plugin, which never navigates the window.
pub fn navigation_lock() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::<tauri::Wry, ()>::new("navigation-lock")
        .on_navigation(|webview, url| {
            use tauri::Manager;

            if !is_app_window(webview.label()) {
                return true;
            }
            let dev_url = webview.app_handle().config().build.dev_url.clone();
            let allowed = is_allowed_navigation_on(
                url,
                dev_url.as_ref(),
                tauri::is_dev(),
                HTTP_APP_ORIGIN,
            );
            if !allowed {
                // The scheme only: the address could carry something private.
                eprintln!(
                    "[security] refused a navigation of the {} window ({} address)",
                    webview.label(),
                    url.scheme()
                );
            }
            allowed
        })
        .build()
}

#[cfg(test)]
#[path = "security_capture_tests.rs"]
mod capture_tests;

#[cfg(test)]
mod app_page_tests {
    use super::{is_allowed_navigation_on, is_app_call_on, is_app_url_on, MAIN_WINDOW_LABEL};

    #[test]
    fn a_main_window_command_refuses_every_other_window() {
        use super::{require_main_window, HUD_LABEL, OVERLAY_LABEL, REFUSED};

        assert!(require_main_window(MAIN_WINDOW_LABEL).is_ok());
        for label in [HUD_LABEL, OVERLAY_LABEL, "Main", "main2", ""] {
            assert_eq!(require_main_window(label), Err(REFUSED.to_string()), "{label:?}");
        }
    }

    const HTTP: bool = true; // Windows, Android
    const CUSTOM: bool = false; // macOS, Linux, iOS

    fn url(raw: &str) -> tauri::Url {
        tauri::Url::parse(raw).expect("test URL parses")
    }

    fn dev() -> tauri::Url {
        url("http://localhost:1420/")
    }

    #[test]
    fn the_bundled_frontend_is_the_app_on_its_own_platform() {
        for raw in [
            "http://tauri.localhost/",
            "http://tauri.localhost/index.html",
            "https://tauri.localhost/settings?tab=keys#top",
            "http://tauri.localhost:80/",
            "https://tauri.localhost:443/",
        ] {
            assert!(is_app_url_on(&url(raw), None, false, HTTP), "{raw}");
        }
        for raw in ["tauri://localhost", "tauri://localhost/index.html"] {
            assert!(is_app_url_on(&url(raw), None, false, CUSTOM), "{raw}");
        }
    }

    #[test]
    fn the_other_platform_s_address_is_not_the_app() {
        // On macOS and Linux `tauri.localhost` is an ordinary host name that
        // any program on this computer could answer for.
        assert!(!is_app_url_on(&url("http://tauri.localhost/"), None, false, CUSTOM));
        assert!(!is_app_url_on(&url("https://tauri.localhost/"), None, false, CUSTOM));
        assert!(!is_app_url_on(&url("tauri://localhost/"), None, false, HTTP));
    }

    #[test]
    fn web_pages_and_lookalikes_are_not_the_app() {
        for raw in [
            "https://example.com/",
            "http://evil.example/tauri.localhost",
            "https://tauri.localhost.evil.example/",
            "https://sub.tauri.localhost/",
            "http://tauri.localhost:8080/",
            "https://tauri.localhost:8443/",
            "http://asset.localhost/C:/Users/someone/page.html",
            "http://ipc.localhost/acp_prompt",
            "tauri://evil.example/",
            "tauri://localhost:1/",
            "asset://localhost/page.html",
            "http://localhost:1420/",
            "http://localhost:3000/",
            "http://localhost/",
            "file:///C:/index.html",
            "data:text/html,hi",
            "about:blank",
            "blob:http://tauri.localhost/0b6f0a2e",
        ] {
            // A release build never trusts the dev server address.
            for platform in [HTTP, CUSTOM] {
                assert!(
                    !is_app_url_on(&url(raw), Some(&dev()), false, platform),
                    "{raw} (http platform: {platform})"
                );
            }
        }
    }

    #[test]
    fn the_dev_server_counts_only_in_a_dev_build_and_only_its_exact_origin() {
        for platform in [HTTP, CUSTOM] {
            assert!(is_app_url_on(&url("http://localhost:1420/editor"), Some(&dev()), true, platform));
            assert!(!is_app_url_on(&url("http://localhost:1421/"), Some(&dev()), true, platform));
            assert!(!is_app_url_on(&url("https://localhost:1420/"), Some(&dev()), true, platform));
            assert!(!is_app_url_on(&url("http://127.0.0.1:1420/"), Some(&dev()), true, platform));
            assert!(!is_app_url_on(&url("http://localhost:1420/"), None, true, platform));
            assert!(!is_app_url_on(&url("http://localhost:1420/"), Some(&dev()), false, platform));
            assert!(!is_app_url_on(&url("https://example.com/"), Some(&dev()), true, platform));
        }
    }

    #[test]
    fn the_main_window_may_load_app_pages_and_what_the_app_page_makes_itself() {
        for raw in [
            "http://tauri.localhost/",
            "https://tauri.localhost/editor#layer",
            "about:blank",
            "about:srcdoc",
            "data:image/png;base64,AAAA",
            "blob:http://tauri.localhost/0b6f0a2e-1111-2222-3333-444444444444",
            "blob:https://tauri.localhost/0b6f0a2e",
        ] {
            assert!(is_allowed_navigation_on(&url(raw), None, false, HTTP), "{raw}");
        }
        for raw in ["tauri://localhost/", "about:blank", "blob:tauri://localhost/0b6f0a2e"] {
            assert!(is_allowed_navigation_on(&url(raw), None, false, CUSTOM), "{raw}");
        }
        assert!(is_allowed_navigation_on(&url("http://localhost:1420/x"), Some(&dev()), true, HTTP));
        assert!(is_allowed_navigation_on(
            &url("blob:http://localhost:1420/0b6f0a2e"),
            Some(&dev()),
            true,
            CUSTOM
        ));
    }

    #[test]
    fn the_main_window_may_not_leave_for_anything_else() {
        for raw in [
            "https://example.com/",
            "http://example.com/",
            "https://accounts.google.com/o/oauth2/v2/auth",
            "http://tauri.localhost:8080/",
            "http://asset.localhost/C:/Users/someone/Downloads/page.html",
            "asset://localhost/home/someone/page.html",
            "file:///C:/Users/someone/page.html",
            "ftp://example.com/x",
            "about:config",
            "blob:https://example.com/0b6f0a2e",
            "blob:http://tauri.localhost:8080/0b6f0a2e",
            "blob:null/0b6f0a2e",
            "mailto:someone@example.com",
            "backstage://open",
            "http://localhost:1420/",
        ] {
            for platform in [HTTP, CUSTOM] {
                assert!(
                    !is_allowed_navigation_on(&url(raw), Some(&dev()), false, platform),
                    "{raw} (http platform: {platform})"
                );
            }
        }
    }

    #[test]
    fn a_command_is_answered_only_for_the_main_window_on_an_app_page() {
        let app = url("http://tauri.localhost/editor");
        assert!(is_app_call_on(MAIN_WINDOW_LABEL, &app, &[], None, false, HTTP));
        assert!(is_app_call_on(
            MAIN_WINDOW_LABEL,
            &app,
            &["http://tauri.localhost"],
            None,
            false,
            HTTP
        ));
        assert!(is_app_call_on(
            MAIN_WINDOW_LABEL,
            &url("tauri://localhost/"),
            &["tauri://localhost"],
            None,
            false,
            CUSTOM
        ));
        // Another window, even on the app page.
        assert!(!is_app_call_on("preview", &app, &[], None, false, HTTP));
        assert!(!is_app_call_on("Main", &app, &[], None, false, HTTP));
        // The main window after it left the app page.
        for page in [
            "https://example.com/",
            "http://tauri.localhost:8080/",
            "http://asset.localhost/C:/page.html",
            "about:blank",
            "data:text/html,hi",
        ] {
            assert!(
                !is_app_call_on(MAIN_WINDOW_LABEL, &url(page), &[], None, false, HTTP),
                "{page}"
            );
        }
    }

    #[test]
    fn a_foreign_frame_inside_the_app_page_is_refused() {
        let app = url("http://tauri.localhost/");
        for origins in [
            &["https://example.com"][..],
            &["null"][..],
            &[""][..],
            &["http://tauri.localhost:8080"][..],
            &["http://tauri.localhost", "https://example.com"][..],
        ] {
            assert!(
                !is_app_call_on(MAIN_WINDOW_LABEL, &app, origins, None, false, HTTP),
                "{origins:?}"
            );
        }
    }

    #[test]
    fn the_dev_server_may_call_commands_only_in_a_dev_build() {
        let page = url("http://localhost:1420/editor");
        let origin = ["http://localhost:1420"];
        assert!(is_app_call_on(MAIN_WINDOW_LABEL, &page, &origin, Some(&dev()), true, HTTP));
        assert!(is_app_call_on(MAIN_WINDOW_LABEL, &page, &origin, Some(&dev()), true, CUSTOM));
        assert!(!is_app_call_on(MAIN_WINDOW_LABEL, &page, &origin, Some(&dev()), false, HTTP));
        assert!(!is_app_call_on(
            MAIN_WINDOW_LABEL,
            &page,
            &["http://localhost:3000"],
            Some(&dev()),
            true,
            HTTP
        ));
    }
}
