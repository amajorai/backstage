use base64::Engine;
use serde::Serialize;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager};

// xinntao/Real-ESRGAN v0.2.5.0 — these ZIPs bundle the binary + DLLs + models/ folder
const RELEASE_BASE: &str = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0";
const UPSCALER_SUBDIR: &str = "upscaler";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// Until the answer starts, and between two pieces of the download.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

#[cfg(target_os = "windows")]
const BINARY_NAME: &str = "realesrgan-ncnn-vulkan.exe";
#[cfg(not(target_os = "windows"))]
const BINARY_NAME: &str = "realesrgan-ncnn-vulkan";

#[cfg(target_os = "windows")]
const RELEASE_ZIP: &str = "realesrgan-ncnn-vulkan-20220424-windows.zip";
#[cfg(target_os = "macos")]
const RELEASE_ZIP: &str = "realesrgan-ncnn-vulkan-20220424-macos.zip";
#[cfg(target_os = "linux")]
const RELEASE_ZIP: &str = "realesrgan-ncnn-vulkan-20220424-ubuntu.zip";

#[cfg(target_os = "windows")]
const PLATFORM: &str = "windows";
#[cfg(target_os = "macos")]
const PLATFORM: &str = "macos";
#[cfg(target_os = "linux")]
const PLATFORM: &str = "ubuntu";

fn upscaler_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data_dir.join(UPSCALER_SUBDIR))
}

fn binary_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(upscaler_dir(app)?.join(BINARY_NAME))
}

#[derive(Serialize, Clone)]
pub struct UpscalerStatus {
    pub available: bool,
    pub path: String,
}

#[tauri::command]
pub async fn upscaler_status(app: AppHandle) -> Result<UpscalerStatus, String> {
    let path = binary_path(&app)?;
    let expected = crate::upscaler_integrity::manifest(PLATFORM)?;
    let verified = crate::upscaler_integrity::verify_installation(&upscaler_dir(&app)?, &expected)?;
    Ok(UpscalerStatus {
        available: verified,
        path: path.to_string_lossy().to_string(),
    })
}

/// No limit on the whole download: the archive is 45 MB, which takes minutes
/// on a slow connection. Only one that stands still is given up.
fn download_client(idle: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(idle)
        .build()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn download_upscaler(app: AppHandle) -> Result<(), String> {
    let dir = upscaler_dir(&app)?;
    let expected = crate::upscaler_integrity::manifest(PLATFORM)?;
    let client = download_client(IDLE_TIMEOUT)?;
    let mut response = client
        .get(format!("{RELEASE_BASE}/{RELEASE_ZIP}"))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success()
        || response
            .content_length()
            .is_some_and(|size| size > 64 * 1024 * 1024)
    {
        return Err("Upscaler download failed".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        if bytes.len() + chunk.len() > 64 * 1024 * 1024 {
            return Err("Upscaler archive exceeds its size limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::upscaler_integrity::install(&bytes, &dir, &expected)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn upscale_image(
    app: AppHandle,
    data_url: String,
    scale: u8,
    model: String,
) -> Result<String, String> {
    let bin = binary_path(&app)?;
    let expected = crate::upscaler_integrity::manifest(PLATFORM)?;
    if !crate::upscaler_integrity::verify_installation(&upscaler_dir(&app)?, &expected)? {
        return Err(
            "Upscaler integrity is unverified. Use the upscale button to reinstall it first."
                .to_string(),
        );
    }

    let dir = upscaler_dir(&app)?;
    let models_dir = dir.join("models");

    let base64_data = data_url
        .split_once(',')
        .map(|(_, b)| b)
        .ok_or("Invalid data URL")?;

    let img_bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|e| e.to_string())?;

    let pid = std::process::id();
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let temp_dir = std::env::temp_dir();
    let input_path = temp_dir.join(format!("bs_usc_in_{pid}_{ts}.png"));
    let output_path = temp_dir.join(format!("bs_usc_out_{pid}_{ts}.png"));

    std::fs::write(&input_path, &img_bytes).map_err(|e| e.to_string())?;

    // realesrgan-x4plus / realesrgan-x4plus-anime are x4-only networks;
    // always run at 4× and let the caller resize to 2× if needed.
    let run_scale = scale.max(4);

    // Remove any stale output file so the existence check below is reliable.
    let _ = std::fs::remove_file(&output_path);

    let mut cmd = tokio::process::Command::new(&bin);
    cmd.args([
        "-i",
        input_path.to_str().unwrap_or_default(),
        "-o",
        output_path.to_str().unwrap_or_default(),
        "-s",
        &run_scale.to_string(),
        "-n",
        &model,
        "-m",
        models_dir.to_str().unwrap_or_default(),
    ]);

    // On Windows, run the console binary without flashing up a cmd window.
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let result = cmd.output().await;

    let _ = std::fs::remove_file(&input_path);

    let output = result.map_err(|e| format!("Failed to run upscaler: {e}"))?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&output_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Upscaler failed: {}", stderr.trim()));
    }

    if !output_path.exists() {
        return Err("Upscaler produced no output file".to_string());
    }

    let out_bytes = std::fs::read(&output_path).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&output_path);

    let b64 = base64::engine::general_purpose::STANDARD.encode(&out_bytes);
    Ok(format!("data:image/png;base64,{b64}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// Answers one request with `pieces` bytes, each one after `pause`.
    fn serve(pieces: usize, pause: Duration) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.read(&mut [0u8; 4096]);
            let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {pieces}\r\n\r\n");
            let _ = stream.write_all(head.as_bytes());
            for _ in 0..pieces {
                std::thread::sleep(pause);
                if stream.write_all(b"x").is_err() {
                    return;
                }
            }
        });
        url
    }

    async fn download(url: String, idle: Duration) -> reqwest::Result<usize> {
        let client = download_client(idle).unwrap();
        let body = client.get(url).send().await?.bytes().await?;
        Ok(body.len())
    }

    #[tokio::test]
    async fn a_slow_download_that_keeps_going_is_finished() {
        // 3 s in all, longer than the 2 s that one piece may take
        let url = serve(6, Duration::from_millis(500));
        assert_eq!(download(url, Duration::from_secs(2)).await.unwrap(), 6);
    }

    #[tokio::test]
    async fn a_download_that_stands_still_is_given_up() {
        let url = serve(1, Duration::from_secs(20));
        let result = download(url, Duration::from_millis(300)).await;
        assert!(result.unwrap_err().is_timeout());
    }
}
