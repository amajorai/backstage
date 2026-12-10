//! File and network access on behalf of agent tools, in one place so the
//! limits are easy to review.
//!
//! - Writing: only into `<app data>/agent-exports/`, under a name Backstage
//!   builds itself (a cleaned hint, a time stamp, a fixed extension). No
//!   caller-chosen folder, no overwrite.
//! - Reading a local image (`backstage_add_image_layer` with `source.path`):
//!   an absolute path of a regular file with an image extension, at most
//!   `MAX_IMAGE_BYTES`, whose header is that of a PNG, JPEG, GIF or WebP
//!   (`image_header`), outside every folder the window's file access is
//!   denied (`protected_paths::refuse_denied_path`). Anything else is
//!   refused, so the tool cannot be used to read documents or keys.
//! - Fetching an image (`source.url`): http or https, no credentials in the
//!   URL, every address the host resolves to must be public (no loopback,
//!   private, link-local, shared or reserved range), the connection is pinned
//!   to the checked address, no proxy, redirects are followed by hand with
//!   the same checks, the body is capped and must be an image.

use std::io::Write as _;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::now_ms;

const EXPORT_DIR: &str = "agent-exports";
const MAX_STEM_CHARS: usize = 60;
const MAX_EXPORT_BYTES: usize = 48 * 1024 * 1024;
const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_REDIRECTS: usize = 4;
const FETCH_TIMEOUT_SECS: u64 = 20;
const CONNECT_TIMEOUT_SECS: u64 = 10;
const MAX_URL_CHARS: usize = 4096;

/// Extensions `agent_write_export` writes, with the bytes a file of that
/// kind starts with.
const WRITABLE_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg"];
/// Extensions `agent_export_path` hands out for exports that another part of
/// the app writes (video).
const RESERVABLE_EXTENSIONS: &[&str] = &["mp4", "webm", "gif"];
const READABLE_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenExport {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageBytes {
    /// Standard base64, no `data:` prefix.
    pub base64: String,
    pub mime_type: String,
}

/// Turns a caller's name hint into a harmless file name stem: letters,
/// digits, space, dash and underscore only, so it can hold no separator, no
/// dot and no drive letter.
fn clean_stem(hint: &str) -> String {
    let mut stem = String::new();
    for c in hint.chars() {
        if stem.chars().count() >= MAX_STEM_CHARS {
            break;
        }
        if c.is_alphanumeric() || c == '-' || c == '_' {
            stem.push(c);
        } else if c == ' ' && !stem.is_empty() && !stem.ends_with(' ') {
            stem.push(' ');
        }
    }
    let stem = stem.trim().to_string();
    if stem.is_empty() {
        "export".to_string()
    } else {
        stem
    }
}

fn export_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No app data folder: {e}"))?;
    let dir = base.join(EXPORT_DIR);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create the export folder: {e}"))?;
    Ok(dir)
}

/// A path in the export folder that does not exist yet.
fn fresh_export_path(dir: &Path, hint: &str, extension: &str) -> PathBuf {
    let stem = clean_stem(hint);
    let stamp = now_ms();
    let mut candidate = dir.join(format!("{stem}-{stamp}.{extension}"));
    let mut attempt = 1u32;
    while candidate.exists() && attempt < 1000 {
        candidate = dir.join(format!("{stem}-{stamp}-{attempt}.{extension}"));
        attempt += 1;
    }
    candidate
}

/// The kind of PNG, JPEG, GIF or WebP image the bytes hold, as a MIME type.
fn sniff_image(bytes: &[u8]) -> Option<&'static str> {
    crate::image_header::kind_of(bytes)
        .filter(|kind| *kind != crate::image_header::ImageKind::Bmp)
        .map(crate::image_header::ImageKind::mime)
}

fn mime_for_extension(extension: &str) -> Option<&'static str> {
    match extension {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        _ => None,
    }
}

/// Writes an image an agent tool rendered into the export folder.
#[tauri::command]
pub fn agent_write_export(
    app: AppHandle,
    file_name: String,
    extension: String,
    data_base64: String,
) -> Result<WrittenExport, String> {
    let extension = extension.to_ascii_lowercase();
    if !WRITABLE_IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err(format!("Cannot export a .{extension} file"));
    }
    if data_base64.len() > MAX_EXPORT_BYTES / 3 * 4 + 4 {
        return Err("The export is too large".to_string());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|_| "The export data is not valid base64".to_string())?;
    if sniff_image(&bytes) != mime_for_extension(&extension) || bytes.is_empty() {
        return Err("The export data does not match its file type".to_string());
    }
    let dir = export_dir(&app)?;
    let path = fresh_export_path(&dir, &file_name, &extension);
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("Could not create the export file: {e}"))?;
    file.write_all(&bytes)
        .map_err(|e| format!("Could not write the export file: {e}"))?;
    Ok(WrittenExport {
        path: path.to_string_lossy().into_owned(),
        bytes: bytes.len() as u64,
    })
}

/// Hands out a path in the export folder for a file another part of the app
/// writes (a video export). Nothing is created besides the folder.
#[tauri::command]
pub fn agent_export_path(
    app: AppHandle,
    file_name: String,
    extension: String,
) -> Result<String, String> {
    let extension = extension.to_ascii_lowercase();
    if !RESERVABLE_EXTENSIONS.contains(&extension.as_str()) {
        return Err(format!("Cannot export a .{extension} file"));
    }
    let dir = export_dir(&app)?;
    Ok(fresh_export_path(&dir, &file_name, &extension)
        .to_string_lossy()
        .into_owned())
}

fn read_image_file(path: &str) -> Result<ImageBytes, String> {
    let given = Path::new(path);
    if !given.is_absolute() {
        return Err("The path must be absolute".to_string());
    }
    // Resolves links, so the checks below look at the real file.
    let real = given
        .canonicalize()
        .map_err(|_| "The file does not exist or cannot be opened".to_string())?;
    let extension = real
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !READABLE_IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err("Only png, jpg, webp and gif files can be added".to_string());
    }
    let meta = std::fs::metadata(&real)
        .map_err(|_| "The file does not exist or cannot be opened".to_string())?;
    if !meta.is_file() {
        return Err("The path is not a file".to_string());
    }
    if meta.len() > MAX_IMAGE_BYTES {
        return Err("The image file is larger than 25 MB".to_string());
    }
    let bytes =
        std::fs::read(&real).map_err(|_| "The file could not be read".to_string())?;
    let Some(mime) = sniff_image(&bytes) else {
        return Err("The file is not a png, jpg, webp or gif image".to_string());
    };
    Ok(ImageBytes {
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        mime_type: mime.to_string(),
    })
}

/// Reads a local image file for `backstage_add_image_layer`.
#[tauri::command]
pub async fn agent_read_image_file(app: AppHandle, path: String) -> Result<ImageBytes, String> {
    let refusal = "Backstage does not read files in that folder.";
    crate::protected_paths::refuse_denied_path(&app, Path::new(&path), refusal)?;
    tauri::async_runtime::spawn_blocking(move || read_image_file(&path))
        .await
        .map_err(|_| "Reading the file stopped unexpectedly".to_string())?
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let octets = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        // 0.0.0.0/8 "this network"
        || octets[0] == 0
        // 100.64.0.0/10 shared address space (carrier NAT)
        || (octets[0] == 100 && (octets[1] & 0b1100_0000) == 64)
        // 192.0.0.0/24 protocol assignments
        || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
        // 198.18.0.0/15 benchmarking
        || (octets[0] == 198 && (octets[1] & 0b1111_1110) == 18)
        // 240.0.0.0/4 reserved
        || octets[0] >= 240)
}

fn is_public_v6(ip: Ipv6Addr) -> bool {
    if let Some(mapped) = ip.to_ipv4_mapped() {
        return is_public_v4(mapped);
    }
    let segments = ip.segments();
    !(ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        // fc00::/7 unique local
        || (segments[0] & 0xfe00) == 0xfc00
        // fe80::/10 link local
        || (segments[0] & 0xffc0) == 0xfe80
        // ::/96 IPv4-compatible (deprecated) and other low addresses
        || (segments[0] == 0 && segments[1] == 0 && segments[2] == 0 && segments[3] == 0)
        // 64:ff9b::/96 and 64:ff9b:1::/48 NAT64: would reach IPv4 hosts
        || segments[0] == 0x0064
        // 2001:db8::/32 documentation
        || (segments[0] == 0x2001 && segments[1] == 0x0db8)
        // 2002::/16 6to4: embeds an IPv4 address
        || segments[0] == 0x2002)
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => is_public_v6(v6),
    }
}

/// Checks one URL of a fetch and returns it with the address to connect to.
async fn screen_url(raw: &str) -> Result<(reqwest::Url, String, SocketAddr), String> {
    if raw.len() > MAX_URL_CHARS {
        return Err("The URL is too long".to_string());
    }
    let url = reqwest::Url::parse(raw).map_err(|_| "The URL is not valid".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Only http and https URLs can be fetched".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("URLs with a user name or password are not fetched".to_string());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "The URL has no host".to_string())?
        .to_string();
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "The URL has no port".to_string())?;
    // `host_str` keeps the brackets of an IPv6 literal; the resolver wants
    // the bare address.
    let lookup_host = host.trim_start_matches('[').trim_end_matches(']').to_string();
    let addresses: Vec<SocketAddr> = tokio::net::lookup_host((lookup_host.as_str(), port))
        .await
        .map_err(|_| "The host of the URL could not be resolved".to_string())?
        .collect();
    if addresses.is_empty() {
        return Err("The host of the URL could not be resolved".to_string());
    }
    // Every address must be public: a name that also resolves to a private
    // address is refused as a whole.
    if !addresses.iter().all(|address| is_public_ip(address.ip())) {
        return Err(
            "The URL points to this computer or a private network, which agents may not fetch"
                .to_string(),
        );
    }
    Ok((url, host, addresses[0]))
}

async fn fetch_image(raw_url: String) -> Result<ImageBytes, String> {
    let mut current = raw_url;
    for _ in 0..=MAX_REDIRECTS {
        let (url, host, address) = screen_url(&current).await?;
        let client = reqwest::Client::builder()
            // A proxy would make the address check meaningless.
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            // Connect to the address that was checked, whatever DNS says later.
            .resolve(&host, address)
            .timeout(Duration::from_secs(FETCH_TIMEOUT_SECS))
            .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
            .user_agent("Backstage")
            .build()
            .map_err(|_| "Could not prepare the download".to_string())?;
        let mut response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "The image could not be downloaded".to_string())?;
        let status = response.status();
        if status.is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| "The server redirected without a target".to_string())?;
            current = url
                .join(location)
                .map_err(|_| "The server redirected to an invalid URL".to_string())?
                .to_string();
            continue;
        }
        if !status.is_success() {
            return Err(format!("The server answered {}", status.as_u16()));
        }
        if response.content_length().unwrap_or(0) > MAX_IMAGE_BYTES {
            return Err("The image is larger than 25 MB".to_string());
        }
        let mut bytes: Vec<u8> = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "The download was interrupted".to_string())?
        {
            if (bytes.len() + chunk.len()) as u64 > MAX_IMAGE_BYTES {
                return Err("The image is larger than 25 MB".to_string());
            }
            bytes.extend_from_slice(&chunk);
        }
        let Some(mime) = sniff_image(&bytes) else {
            return Err("The URL did not return a png, jpg, webp or gif image".to_string());
        };
        return Ok(ImageBytes {
            base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
            mime_type: mime.to_string(),
        });
    }
    Err("Too many redirects".to_string())
}

/// Downloads an image for `backstage_add_image_layer`.
#[tauri::command]
pub async fn agent_fetch_image(url: String) -> Result<ImageBytes, String> {
    fetch_image(url).await
}

/// Absolute path of the running Backstage executable, for the stdio
/// registration snippets in Settings.
#[tauri::command]
pub fn agent_exe_path() -> Option<String> {
    std::env::current_exe()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stems_cannot_leave_the_folder() {
        assert_eq!(clean_stem("../../etc/passwd"), "etcpasswd");
        assert_eq!(clean_stem("C:\\Windows\\system32"), "CWindowssystem32");
        assert_eq!(clean_stem("  my   title  "), "my title");
        assert_eq!(clean_stem(""), "export");
        assert_eq!(clean_stem("..."), "export");
        assert_eq!(clean_stem(&"a".repeat(500)).chars().count(), MAX_STEM_CHARS);
        let stem = clean_stem("name.with.dots/and\\slashes:colon");
        assert!(!stem.contains('.') && !stem.contains('/') && !stem.contains('\\') && !stem.contains(':'));
    }

    #[test]
    fn export_paths_stay_in_the_folder_and_are_fresh() {
        let dir = std::env::temp_dir();
        let path = fresh_export_path(&dir, "../escape", "png");
        assert_eq!(path.parent(), Some(dir.as_path()));
        assert_eq!(path.extension().and_then(|e| e.to_str()), Some("png"));
        assert!(!path.exists());
    }

    #[test]
    fn images_are_recognized_by_their_header() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\0\x01\0\0\0\x01";
        assert_eq!(sniff_image(png), Some("image/png"));
        assert_eq!(sniff_image(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(sniff_image(b"GIF89a\x01\0\x01\0\0\0\0"), Some("image/gif"));
        assert_eq!(sniff_image(b"RIFF\x0c\0\0\0WEBPVP8 \0\0\0\0"), Some("image/webp"));
        // Only the first bytes of an image are not enough.
        assert_eq!(sniff_image(b"GIF89a..."), None);
        // A BMP is not one of the kinds an agent may add.
        let mut bmp = b"BM\x1e\0\0\0\0\0\0\0\x1a\0\0\0\x0c\0\0\0".to_vec();
        bmp.resize(30, 0);
        assert_eq!(crate::image_header::kind_of(&bmp), Some(crate::image_header::ImageKind::Bmp));
        assert_eq!(sniff_image(&bmp), None);
        assert_eq!(sniff_image(b"-----BEGIN OPENSSH PRIVATE KEY-----"), None);
        assert_eq!(sniff_image(b"<svg xmlns"), None);
        assert_eq!(sniff_image(b""), None);
    }

    #[test]
    fn relative_and_non_image_paths_are_refused() {
        assert!(read_image_file("relative/file.png").is_err());
        let exe = std::env::current_exe().expect("test binary path");
        assert!(read_image_file(&exe.to_string_lossy()).is_err());
    }

    #[test]
    fn private_and_local_addresses_are_not_public() {
        for local in [
            "127.0.0.1", "10.0.0.1", "172.16.5.4", "192.168.1.1", "169.254.169.254",
            "0.0.0.0", "100.64.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
            "192.0.0.8", "240.0.0.1", "0.1.2.3",
        ] {
            assert!(!is_public_ip(local.parse().expect(local)), "{local}");
        }
        for local in [
            "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1",
            "::ffff:10.0.0.1", "ff02::1", "64:ff9b::7f00:1", "2001:db8::1", "2002:7f00:1::1",
            "::7f00:1",
        ] {
            assert!(!is_public_ip(local.parse().expect(local)), "{local}");
        }
        for public in ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "::ffff:1.1.1.1"] {
            assert!(is_public_ip(public.parse().expect(public)), "{public}");
        }
    }
}
