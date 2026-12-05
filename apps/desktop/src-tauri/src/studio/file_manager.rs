//! Opens the system file manager at a file: "Show in folder" for exports and
//! screenshots. The path is always passed as an argument, never a shell string.

use std::path::Path;

/// Opens File Explorer with `file` selected. explorer.exe parses its own
/// command line and only understands `/select,"<path>"`. The standard argument
/// quoting of `Command::arg` wraps the whole switch in quotes when the path has
/// a space, which Explorer does not parse, so it opens its default folder
/// instead. The argument is therefore passed with `raw_arg`, unquoted again.
#[cfg(target_os = "windows")]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    let select = explorer_select_arg(file)?;
    std::process::Command::new("explorer.exe").raw_arg(select).spawn().map(|_| ())
}

/// The `/select,"<path>"` argument for explorer.exe. A path holding `"` is
/// refused: no Windows file name contains one, so such a path is malformed, and
/// it would leave an unbalanced quote in the raw command line.
#[cfg(target_os = "windows")]
pub(crate) fn explorer_select_arg(file: &Path) -> std::io::Result<std::ffi::OsString> {
    if file.as_os_str().to_string_lossy().contains('"') {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "the path contains a double quote",
        ));
    }
    let mut select = std::ffi::OsString::from("/select,\"");
    select.push(file.as_os_str());
    select.push("\"");
    Ok(select)
}

#[cfg(target_os = "macos")]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    std::process::Command::new("open").arg("-R").arg(file).spawn().map(|_| ())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    let folder = file.parent().unwrap_or(file);
    std::process::Command::new("xdg-open").arg(folder).spawn().map(|_| ())
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::explorer_select_arg;
    use std::path::Path;

    #[test]
    fn explorer_select_quotes_a_path_with_spaces() {
        let arg = explorer_select_arg(Path::new(r"C:\a b\c d.png")).unwrap();
        assert_eq!(arg, r#"/select,"C:\a b\c d.png""#);
    }

    #[test]
    fn explorer_select_quotes_a_path_without_spaces_the_same_way() {
        let arg = explorer_select_arg(Path::new(r"C:\shots\clip.png")).unwrap();
        assert_eq!(arg, r#"/select,"C:\shots\clip.png""#);
    }

    #[test]
    fn explorer_select_refuses_a_path_with_a_double_quote() {
        let err = explorer_select_arg(Path::new(r#"C:\a"b\c.png"#)).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::InvalidInput);
    }
}
