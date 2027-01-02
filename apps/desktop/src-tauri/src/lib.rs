use tauri::Manager;
#[cfg(any(target_os = "windows", target_os = "linux"))]
use tauri_plugin_decorum::WebviewWindowExt;

// Declare modules
mod acp_secrets;
pub mod backup;
#[cfg(feature = "bria")]
pub mod background_removal;
pub mod acp;
pub mod embeddings;
mod collab;
pub mod http_bridge;
mod http_auth;
mod export_write;
mod folder_picks;
mod plugin_guard;
mod protected_paths;
mod secret_folders;
mod secure_entry;
pub mod secure_storage;
mod secure_storage_status;
mod storage_key;
mod vault_helper;
mod data_migration;
mod image_header;
mod private_settings;
mod settings_file;
mod windows_aliases;
pub mod hf;
pub mod security;
#[cfg(target_os = "macos")]
mod mac_quit;
#[cfg(target_os = "windows")]
mod single_instance;
mod telemetry;
pub mod studio;
mod system_fonts;
pub mod tools;
pub mod upscale;
mod upscaler_integrity;
mod update_install;
mod agent_in_app;
mod logo_fetch;
pub mod provider_http;
#[cfg(debug_assertions)]
mod webview_args;
#[cfg(target_os = "windows")]
mod window_icon;
pub mod youtube_oauth;
#[cfg(test)]
mod asset_scope_tests;
#[cfg(test)]
mod fs_scope_tests;
#[cfg(test)]
mod csp_tests;

#[tauri::command]
async fn migrate_app_data(app: tauri::AppHandle) -> Result<bool, String> {
    let new_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    data_migration::migrate_app_data_to(&new_data_dir)
}

#[tauri::command]
async fn fetch_as_base64(url: String) -> Result<String, String> {
    let mut response = crate::logo_fetch::client()?.get(crate::logo_fetch::logo_url(&url)?).send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() || response.content_length().is_some_and(|size| size > crate::logo_fetch::MAX_LOGO_BYTES as u64) { return Err("Logo download failed".into()); }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        if bytes.len() + chunk.len() > crate::logo_fetch::MAX_LOGO_BYTES { return Err("Logo exceeds its size limit".into()); }
        bytes.extend_from_slice(&chunk);
    }

    use base64::Engine;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
fn is_bria_available() -> bool {
    cfg!(feature = "bria")
}

/// Whether this build includes the local (fastembed/ONNX) embedding engine.
/// False on targets without an ort prebuilt (e.g. macOS Intel); the frontend
/// uses this to fall back to Gemini embeddings.
#[tauri::command]
fn local_embeddings_available() -> bool {
    cfg!(feature = "local-embeddings")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    // Before anything else: the quiet installer's relaunch after the user
    // quit must not open a window, and the updater's install mode and
    // endpoint depend on how this copy was installed.
    update_install::exit_if_user_quit(&context);
    // The app may be in the tray already: show that one instead.
    #[cfg(target_os = "windows")]
    single_instance::exit_if_running(&context.config().identifier);
    // A start at sign-in stays in the tray.
    studio::background::prepare_start(context.config_mut());
    update_install::configure(&mut context);
    // The asset protocol scope is built from the config, so the case blind
    // deny of the home folder's secrets goes in before the build.
    protected_paths::deny_asset_access(&mut context.config_mut().app.security.asset_protocol.scope);
    // Before any database opens, so SQL from the page cannot ATTACH a file.
    plugin_guard::block_attached_databases().expect("SQLite attach limit");
    // WebDriver (E2E) and webview debugging pass switches in an environment
    // variable that WebView2 skips for apps with switches of their own. Debug
    // builds only (E2E builds with --debug): a released build never takes
    // browser switches from the environment.
    #[cfg(debug_assertions)]
    let context = {
        let mut context = context;
        webview_args::add_env_browser_args(context.config_mut());
        context
    };
    // Tells when the process of a window's page dies.
    telemetry::web_process::watch(tauri::Builder::default())
        .plugin(tauri_plugin_decorum::init())
        // File and save dialogs only: folders are picked through
        // `folder_picks::pick_folder`, which refuses one too broad.
        .plugin(plugin_guard::guard(tauri_plugin_dialog::init(), plugin_guard::dialog_check))
        .plugin(tauri_plugin_fs::init())
        .plugin(plugin_guard::guard(tauri_plugin_sql::Builder::new().build(), plugin_guard::sql_check))
        .plugin(plugin_guard::guard(tauri_plugin_store::Builder::default().build(), plugin_guard::store_check))
        .plugin(tauri_plugin_opener::init())
        .plugin(update_install::updater_plugin())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![studio::background::HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_deep_link::init())
        // System-wide shortcuts, registered from Rust only: the capture
        // shortcuts while the app runs (`studio::capture_shortcuts`), pause,
        // stop and delete while a recording runs (`studio::global_hotkeys`).
        // No capability grants the webview the plugin's own commands.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // The app's windows stay on the app page (`security::navigation_lock`).
        .plugin(security::navigation_lock())
        // A page that starts to load in a window drops the AI provider
        // requests of the page before it (`provider_http::table`).
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                if let Some(requests) = webview.try_state::<provider_http::ProviderHttpState>() {
                    requests.cancel_all(webview.label());
                }
            }
        })
        // The frozen frame of a screenshot overlay session, served from
        // memory (`studio::capture_protocol`; 404 for anything but the
        // current session's frame). The BMP is built off the main thread.
        .register_asynchronous_uri_scheme_protocol(studio::capture_protocol::FRAME_SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let label = ctx.webview_label().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(studio::capture_protocol::frame_response(&app, &label, &request));
            });
        })
        .setup(|app| {
            // First: keep the window's file access out of the secret folders
            // in any letter case (`secret_folders`).
            secret_folders::deny_window_access(app.handle())?;
            // Keeps a crash for the next start, and sends one from before.
            telemetry::problem_report::start(app.handle());

            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                let main_window = app.get_webview_window("main").unwrap();
                main_window.create_overlay_titlebar().unwrap();
                // Taskbar, Alt-Tab and title bar icons at the exact sizes of
                // the display scale, from the exe's icon (`window_icon`).
                #[cfg(target_os = "windows")]
                window_icon::apply(main_window.hwnd());
            }

            // Initialize Secure Storage
            let app_data_dir = app.path().app_data_dir().unwrap();
            let app_name = app.package_info().name.clone();

            data_migration::migrate_app_data_to(&app_data_dir).map_err(std::io::Error::other)?;
            // Before anything opens the data: half a restore is taken back.
            backup::commands::undo_unfinished_restore(app.handle());
            // Before anything opens the store: a damaged settings file is put back.
            settings_file::protect(&app_data_dir);
            // Never a panic: without a key store the app starts with secure
            // storage off and tells the user (`secure_storage_status`).
            secure_storage_status::start(&app_name, &app_data_dir);
            // Moves the capture settings and the ffmpeg program out of the
            // store the page can write, once, before anything reads them.
            studio::settings_migration::run(app.handle(), &app_data_dir);
            // Before the page can import: what an import cut short left behind.
            studio::media_import::clear_cut_short_imports(&app_data_dir);

            // Initialize Embedding DB (sqlite-vec)
            let embedding_conn = embeddings::init_embedding_db(&app_data_dir)
                .expect("Failed to initialize embedding database");
            app.manage(embeddings::EmbeddingDb(std::sync::Mutex::new(
                embedding_conn,
            )));

            // Initialize the local embedding engine (fastembed / ONNX). Models
            // live under app_data/models/embeddings and load lazily on first use.
            // Excluded on builds without the `local-embeddings` feature (e.g.
            // macOS Intel); those fall back to Gemini embeddings at runtime.
            #[cfg(feature = "local-embeddings")]
            {
                let embed_cache_dir = app_data_dir.join("models").join("embeddings");
                let idle_secs: u64 = {
                    use tauri_plugin_store::StoreExt;
                    app.store("settings.json")
                        .ok()
                        .and_then(|store| store.get("embedding_idle_timeout_secs"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(300)
                };
                app.manage(embeddings::LocalEmbedder::new(embed_cache_dir, idle_secs));
                embeddings::spawn_idle_unloader(app.handle().clone());
            }

            // The tool registry that every agent surface calls into.
            app.manage(tools::ToolsState::new());

            // AI provider requests in flight (`provider_http_*`).
            app.manage(provider_http::ProviderHttpState::new());

            // Hugging Face model downloads and reads (`hf_*`).
            app.manage(hf::HfState::default());

            // Studio (recording, media tools, export): one state for all
            // `studio_*` commands. Nothing runs until a command asks for it.
            app.manage(studio::StudioState::new());
            // Editing together: no socket opens until a session starts.
            app.manage(collab::CollabState::default());
            // Capture toolbar: system-wide shortcuts from the saved settings,
            // and the toolbar and overlay windows created hidden 1.5 s later.
            studio::capture_shortcuts::start(app.handle());
            studio::capture_windows::prewarm(app.handle());
            // The tray icon, which also keeps the shortcuts working after the
            // window is closed.
            studio::background::start(app.handle());
            #[cfg(target_os = "macos")]
            mac_quit::install(app.handle());
            #[cfg(target_os = "windows")]
            single_instance::listen(app.handle());

            // Local MCP bridge for agents. It listens only while the user has
            // the agent feature on; the settings page turns it on and off at
            // runtime through `mcp_bridge_set_enabled`.
            let bridge = http_bridge::BridgeManager::new();
            app.manage(bridge.clone());
            let app_handle = app.handle().clone();
            http_bridge::start_if_enabled(&app_handle, &bridge);

            Ok(())
        })
        // Every command below answers only the app's own page: the main
        // window for all of them, the capture toolbar and overlay only for
        // their own few (`security::app_page_only`, `window_may_call`).
        .invoke_handler(security::app_page_only(tauri::generate_handler![
            acp::acp_prompt,
            tools::agent_tool_result,
            agent_in_app::agent_tool_call_in_app,
            provider_http::provider_http_send,
            provider_http::provider_http_read,
            provider_http::provider_http_cancel,
            provider_http::custom_endpoint::provider_http_custom_endpoint,
            provider_http::custom_endpoint::provider_http_allow_custom_endpoint,
            provider_http::custom_endpoint::provider_http_forget_custom_endpoint,
            hf::hf_download,
            hf::hf_cancel,
            hf::hf_cached,
            hf::hf_read,
            hf::hf_cache_delete,
            hf::hf_stream_open,
            hf::hf_stream_read,
            hf::token::hf_token_status,
            hf::token::hf_token_save,
            hf::token::hf_token_remove,
            telemetry::telemetry_status,
            telemetry::analytics_capture,
            telemetry::log_ingest,
            telemetry::telemetry_set_enabled,
            telemetry::problem_report::problem_report_send,
            collab::collab_seat,
            collab::collab_host,
            collab::collab_invite,
            collab::collab_revoke,
            collab::collab_join,
            collab::collab_send,
            collab::collab_leave,
            tools::agent_tools_set_domains,
            tools::agent_tools_list,
            tools::permissions::agent_permission_respond,
            tools::permissions::agent_permission_pending,
            tools::permissions::agent_policy_get,
            tools::permissions::agent_policy_set,
            tools::files::agent_write_export,
            tools::files::agent_export_path,
            tools::files::agent_read_image_file,
            tools::files::agent_fetch_image,
            tools::files::agent_exe_path,
            http_bridge::mcp_bridge_status,
            http_bridge::mcp_bridge_set_enabled,
            http_bridge::mcp_bridge_token_reveal,
            http_bridge::mcp_bridge_token_rotate,
            secure_storage::secure_storage_store,
            secure_storage::secure_storage_retrieve,
            secure_storage::secure_storage_remove_encrypted,
            secure_storage::secure_storage_exists,
            secure_storage::secure_storage_store_batch,
            secure_storage::secure_storage_retrieve_batch,
            secure_storage::secure_storage_list_keys,
            secure_storage::secure_storage_clear_all,
            secure_storage_status::secure_storage_status,
            embeddings::store_embedding,
            embeddings::mark_embedding_failed,
            embeddings::delete_embedding,
            embeddings::delete_embeddings_batch,
            embeddings::search_similar_embeddings,
            embeddings::get_embedded_project_ids,
            embeddings::get_failed_embedding_ids,
            embeddings::get_embedding_stats,
            embeddings::get_failure_reasons,
            embeddings::reset_failed_embeddings,
            embeddings::clear_embeddings_other_model,
            #[cfg(feature = "local-embeddings")]
            embeddings::embedding_model_status,
            #[cfg(feature = "local-embeddings")]
            embeddings::download_embedding_models,
            #[cfg(feature = "local-embeddings")]
            embeddings::embed_image,
            #[cfg(feature = "local-embeddings")]
            embeddings::embed_text,
            #[cfg(feature = "local-embeddings")]
            embeddings::set_embedding_idle_timeout,
            #[cfg(feature = "local-embeddings")]
            embeddings::unload_embedding_models,
            fetch_as_base64,
            export_write::write_export,
            folder_picks::pick_folder,
            http_bridge::mcp_bridge_configuration,
            is_bria_available,
            local_embeddings_available,
            backup::commands::backup_manifest,
            backup::commands::backup_size,
            backup::commands::export_backup,
            backup::commands::import_backup,
            backup::commands::wipe_app_data,
            migrate_app_data,
            update_install::update_install_info,
            update_install::set_update_installing,
            update_install::quit_marker::mark_update_quit,
            system_fonts::list_system_fonts,
            system_fonts::refresh_system_fonts,
            upscale::upscaler_status,
            upscale::download_upscaler,
            upscale::upscale_image,
            youtube_oauth::sign_in::youtube_oauth_initiate,
            youtube_oauth::sign_in::youtube_oauth_cancel,
            youtube_oauth::session::youtube_oauth_status,
            youtube_oauth::session::youtube_access_token,
            youtube_oauth::session::youtube_oauth_sign_out,
            youtube_oauth::session::youtube_oauth_save_client,
            youtube_oauth::session::youtube_oauth_forget_client,
            #[cfg(feature = "bria")]
            background_removal::bria_model_status,
            #[cfg(feature = "bria")]
            background_removal::download_bria_model,
            #[cfg(feature = "bria")]
            background_removal::remove_background_bria,
            #[cfg(feature = "bria")]
            background_removal::bria_v2_model_status,
            #[cfg(feature = "bria")]
            background_removal::download_bria_v2_model,
            #[cfg(feature = "bria")]
            background_removal::remove_background_bria_v2,
            studio::ffmpeg::studio_ffmpeg_status,
            studio::ffmpeg::studio_ffmpeg_install,
            studio::ffmpeg::studio_ffmpeg_choose_custom,
            studio::capture::studio_capture_capabilities,
            studio::capture::studio_list_displays,
            studio::capture::studio_list_windows,
            studio::capture::studio_open_capture_permission_settings,
            studio::recorder::studio_start_recording,
            studio::recorder::studio_pause_recording,
            studio::recorder::studio_resume_recording,
            studio::recorder::studio_stop_recording,
            studio::recorder::studio_cancel_recording,
            studio::recorder::studio_recording_status,
            studio::recorder::studio_recover_recordings,
            studio::media::studio_probe_media,
            studio::media::studio_finalize_webview_track,
            studio::media_import::studio_import_video,
            studio::media_import::studio_import_stills,
            studio::media::studio_audio_peaks,
            studio::reference::studio_reference_measure,
            studio::reference::studio_reference_cancel,
            studio::reference::studio_reference_keep_frames,
            studio::reference::studio_reference_remove,
            studio::background_image::studio_adopt_background_image,
            studio::chunks::studio_chunk_open,
            studio::chunks::studio_chunk_append,
            studio::chunks::studio_chunk_close,
            studio::export::studio_export_start,
            studio::export::studio_export_write,
            studio::export::studio_export_finish,
            studio::export::studio_export_cancel,
            studio::export::studio_reveal_export,
            studio::screenshot::studio_screenshot_begin,
            studio::screenshot::studio_overlay_ready,
            studio::screenshot::studio_screenshot_commit,
            studio::screenshot::studio_screenshot_cancel,
            studio::screenshot::studio_screenshot_display,
            studio::screenshot::studio_screenshot_delete,
            studio::screenshot::studio_screenshot_reveal,
            studio::screenshot::studio_screenshot_copy,
            studio::capture_windows::studio_overlay_set_passthrough,
            studio::capture_windows::studio_overlay_hide,
            studio::capture_windows::studio_hud_show,
            studio::capture_windows::studio_hud_hide,
            studio::capture_settings::studio_capture_settings_get,
            studio::capture_settings::studio_capture_settings_set,
            studio::capture_settings::studio_capture_shortcuts_pause,
            studio::screenshot::studio_overlay_display,
            studio::capture_displays::studio_capture_display_previews,
            studio::capture_displays::studio_capture_display_get,
            studio::capture_displays::studio_capture_display_set,
            studio::capture_displays::studio_capture_area_remember,
            studio::background::studio_close_quits,
            studio::background::studio_quit_hold,
            studio::background::studio_quit,
        ]))
        .on_window_event(|window, event| {
            // Closing the main window leaves Backstage in the tray. A close
            // that ends the app and that the update flow holds must still
            // end, also when the webview hangs.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !studio::background::hide_on_close(window, api) {
                    update_install::guard_close(window);
                }
            }
            // The main window moved to a display with another scale: reload
            // its icons at that scale's sizes.
            #[cfg(target_os = "windows")]
            if let tauri::WindowEvent::ScaleFactorChanged { .. } = event {
                if window.label() == "main" {
                    window_icon::apply(window.hwnd());
                }
            }
            // The main window is gone (closed, or its webview crashed and
            // the window was torn down): a recording or an export must not
            // go on without it.
            if let tauri::WindowEvent::Destroyed = event {
                if window.label() == "main" {
                    // The capture toolbar and overlay would keep the app
                    // running with no main window; close them too.
                    studio::capture_windows::close_all(window.app_handle());
                    studio::shutdown_blocking(window.app_handle());
                    collab::shutdown_blocking(window.app_handle());
                }
            }
        })
        .build(context)
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // The event loop runs: a startup warning can be shown now.
            if let tauri::RunEvent::Ready = event {
                secure_storage_status::warn_if_unavailable(app_handle);
            }
            // App exit: stop a running recording properly and kill export
            // jobs, so no ffmpeg process outlives Backstage.
            if let tauri::RunEvent::Exit = event {
                studio::shutdown_blocking(app_handle);
                collab::shutdown_blocking(app_handle);
            }
            // After the shutdown above: a restart that keeps one Dock icon.
            #[cfg(target_os = "macos")]
            update_install::mac_restart::on_run_event(app_handle, &event);
            // A click on the Dock icon while the window is closed.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                studio::background::show_main(app_handle);
            }
        });
}
