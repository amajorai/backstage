//! The system the app runs on, for a problem report: name, version and
//! processor, for example `Windows 10.0.26100 (x86_64)`. Nothing that names
//! the computer or its user.

use std::sync::OnceLock;

const MAX_CHARS: usize = 80;

pub(super) fn os_name() -> &'static str {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| {
        let system = system().unwrap_or_else(|| std::env::consts::OS.to_string());
        let system: String =
            system.chars().filter(|c| !c.is_control()).take(MAX_CHARS).collect();
        format!("{system} ({})", std::env::consts::ARCH)
    })
}

#[cfg(target_os = "windows")]
fn system() -> Option<String> {
    /// `OSVERSIONINFOW`.
    #[repr(C)]
    struct VersionInfo {
        size: u32,
        major: u32,
        minor: u32,
        build: u32,
        platform: u32,
        service_pack: [u16; 128],
    }
    #[link(name = "ntdll")]
    extern "system" {
        fn RtlGetVersion(info: *mut VersionInfo) -> i32;
    }
    let mut info = VersionInfo {
        size: std::mem::size_of::<VersionInfo>() as u32,
        major: 0,
        minor: 0,
        build: 0,
        platform: 0,
        service_pack: [0; 128],
    };
    // SAFETY: the struct has the layout and the size Windows expects, and it
    // outlives the call.
    let status = unsafe { RtlGetVersion(&mut info) };
    (status == 0).then(|| format!("Windows {}.{}.{}", info.major, info.minor, info.build))
}

#[cfg(target_os = "macos")]
fn system() -> Option<String> {
    let text = std::fs::read_to_string("/System/Library/CoreServices/SystemVersion.plist").ok()?;
    mac_version(&text).map(|version| format!("macOS {version}"))
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn system() -> Option<String> {
    linux_name(&std::fs::read_to_string("/etc/os-release").ok()?)
}

#[cfg(any(test, target_os = "macos"))]
fn mac_version(plist: &str) -> Option<String> {
    let (_, after) = plist.split_once("<key>ProductVersion</key>")?;
    let (_, value) = after.split_once("<string>")?;
    let (version, _) = value.split_once("</string>")?;
    Some(version.trim().to_string())
}

#[cfg(any(test, not(any(target_os = "windows", target_os = "macos"))))]
fn linux_name(os_release: &str) -> Option<String> {
    let name = os_release.lines().find_map(|line| line.strip_prefix("PRETTY_NAME="))?;
    Some(name.trim_matches('"').to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn this_computer_has_a_name_with_its_processor() {
        let name = os_name();
        assert!(name.ends_with(&format!("({})", std::env::consts::ARCH)), "{name}");
        #[cfg(target_os = "windows")]
        assert!(name.starts_with("Windows 10."), "{name}");
    }

    #[test]
    fn the_version_files_of_macos_and_linux_are_read() {
        let plist = "<dict>\n\t<key>ProductName</key>\n\t<string>macOS</string>\n\t<key>ProductVersion</key>\n\t<string>15.1</string>\n</dict>";
        assert_eq!(mac_version(plist).as_deref(), Some("15.1"));
        assert_eq!(mac_version("<dict/>"), None);
        let release = "NAME=\"Ubuntu\"\nPRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\nID=ubuntu\n";
        assert_eq!(linux_name(release).as_deref(), Some("Ubuntu 24.04.1 LTS"));
        assert_eq!(linux_name("ID=void\n"), None);
    }
}
