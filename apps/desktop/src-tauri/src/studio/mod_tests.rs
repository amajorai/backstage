//! Unit tests of the shared studio helpers: file name and path checks (the
//! guard against path traversal), the UUID, the error text and the stderr
//! line picker.

use super::*;

#[test]
fn plain_file_names_pass_unchanged() {
    for name in ["camera.webm", "mic.m4a", "display-001.ts", "a b.mp4", "x"] {
        assert_eq!(validate_file_name(name).unwrap(), name);
    }
}

#[test]
fn names_that_could_leave_the_folder_are_refused() {
    let long = "a".repeat(129);
    let refused = [
        "",
        ".",
        "..",
        "../camera.webm",
        "..\\camera.webm",
        "sub/camera.webm",
        "sub\\camera.webm",
        "C:camera.webm",
        "camera.webm:stream",
        "/etc/passwd",
        "camera..webm",
        "camera.webm.",
        "camera.webm ",
        "nul\0.webm",
        "line\nbreak.webm",
        long.as_str(),
    ];
    for name in refused {
        let error = validate_file_name(name).expect_err(name);
        assert!(error.0.contains("is not a plain file name"), "{}", error.0);
    }
    assert!(validate_file_name(&"a".repeat(128)).is_ok());
}

#[test]
fn require_absolute_file_accepts_only_an_existing_regular_file() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("mic.m4a");
    std::fs::write(&file, b"x").unwrap();
    let text = file.to_str().unwrap();
    assert_eq!(require_absolute_file(text).unwrap(), file);

    // A folder, a missing file, a relative path, an empty path, a NUL.
    assert!(require_absolute_file(dir.path().to_str().unwrap()).is_err());
    assert!(require_absolute_file(dir.path().join("missing.m4a").to_str().unwrap()).is_err());
    assert!(require_absolute_file("mic.m4a").is_err());
    assert!(require_absolute_file("-i").is_err());
    assert!(require_absolute_file("").is_err());
    assert!(require_absolute_file(&format!("{text}\0")).is_err());
}

#[test]
fn uuid_v4_has_the_version_and_variant_bits() {
    let mut seen = std::collections::HashSet::new();
    for _ in 0..64 {
        let id = uuid_v4();
        let parts: Vec<&str> = id.split('-').collect();
        assert_eq!(parts.iter().map(|part| part.len()).collect::<Vec<_>>(), vec![8, 4, 4, 4, 12], "{id}");
        assert!(id.chars().all(|c| c == '-' || (c.is_ascii_hexdigit() && !c.is_ascii_uppercase())), "{id}");
        assert!(parts[2].starts_with('4'), "{id}");
        assert!(matches!(parts[3].chars().next(), Some('8' | '9' | 'a' | 'b')), "{id}");
        assert!(seen.insert(id));
    }
}

#[test]
fn last_lines_skips_blank_lines_and_keeps_the_order() {
    let text = "one\n\n  two  \nthree\n\n";
    assert_eq!(last_lines(text, 2), "two\nthree");
    assert_eq!(last_lines(text, 10), "one\ntwo\nthree");
    assert_eq!(last_lines(text, 0), "");
    assert_eq!(last_lines("", 3), "");
}

#[test]
fn errors_serialize_to_the_bare_sentence() {
    let error = StudioError::new("Nothing was recorded.");
    assert_eq!(error.to_string(), "Nothing was recorded.");
    assert_eq!(serde_json::to_string(&error).unwrap(), "\"Nothing was recorded.\"");
    let from_io: StudioError = std::io::Error::new(std::io::ErrorKind::NotFound, "gone").into();
    assert!(from_io.0.contains("gone"), "{}", from_io.0);
}
