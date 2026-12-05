//! WebView2 switches from the WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS variable.
//!
//! WebView2 skips that variable when the app passes switches of its own, and
//! wry always does (the defaults below when a window sets none). msedgedriver,
//! which tauri-driver uses for the E2E tests, hands its debugging switches
//! over in exactly that variable, so they never reached the webview and every
//! session failed with "DevToolsActivePort file doesn't exist" (E2E Tests, red
//! since 9 Oct; WebView2 158 on windows-latest). When the variable is set,
//! each window gets its own switches (or wry's defaults) followed by the
//! variable's. Without the variable nothing changes.
//!
//! Debug builds only: `lib.rs` compiles this module and its call under
//! `#[cfg(debug_assertions)]`, and the E2E workflow builds with `--debug`.
//! A released build must not take browser switches from the environment,
//! where any process of the same user could turn on remote debugging.

const ENV_ARGS: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";

/// The switches wry passes for a window without its own (wry's webview2
/// `create_environment`: no mini menu, no SmartScreen, sound without a click).
const WRY_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// The window's switches followed by the variable's, or None to leave the
/// window as it is (no variable, or only blanks in it).
fn merged_args(own: Option<&str>, from_env: Option<&str>) -> Option<String> {
    let extra = from_env.map(str::trim).filter(|args| !args.is_empty())?;
    Some(format!("{} {extra}", own.unwrap_or(WRY_DEFAULT_ARGS)))
}

/// Adds the variable's switches to every window of the app config.
pub fn add_env_browser_args(config: &mut tauri::Config) {
    let from_env = std::env::var(ENV_ARGS).ok();
    for window in &mut config.app.windows {
        if let Some(args) = merged_args(
            window.additional_browser_args.as_deref(),
            from_env.as_deref(),
        ) {
            window.additional_browser_args = Some(args);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_the_variable_the_window_keeps_its_switches() {
        assert_eq!(merged_args(None, None), None);
        assert_eq!(merged_args(Some("--own"), None), None);
        assert_eq!(merged_args(None, Some("   ")), None);
    }

    #[test]
    fn the_variable_comes_after_wry_defaults() {
        assert_eq!(
            merged_args(None, Some(" --remote-debugging-port=0 --enable-automation ")).as_deref(),
            Some(
                "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --remote-debugging-port=0 --enable-automation"
            )
        );
    }

    #[test]
    fn the_variable_comes_after_the_window_own_switches() {
        assert_eq!(
            merged_args(Some("--own"), Some("--remote-debugging-port=0")).as_deref(),
            Some("--own --remote-debugging-port=0")
        );
    }

    #[test]
    fn every_window_of_the_config_gets_the_switches() {
        let mut config: tauri::Config = serde_json::from_value(serde_json::json!({
            "identifier": "com.example.test",
            "app": { "windows": [{ "label": "a" }, { "label": "b", "additionalBrowserArgs": "--own" }] }
        }))
        .expect("test config");
        std::env::set_var(ENV_ARGS, "--remote-debugging-port=0");
        add_env_browser_args(&mut config);
        std::env::remove_var(ENV_ARGS);
        let args: Vec<_> = config
            .app
            .windows
            .iter()
            .map(|w| w.additional_browser_args.clone())
            .collect();
        assert_eq!(
            args,
            vec![
                Some(format!("{WRY_DEFAULT_ARGS} --remote-debugging-port=0")),
                Some("--own --remote-debugging-port=0".to_string()),
            ]
        );
    }
}
