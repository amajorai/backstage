// URL and path rules of `capture_protocol.rs`.

use super::*;

#[test]
fn frame_urls_use_the_platform_form_of_the_scheme() {
    let id = "0b7f5f8e-6d3c-4b8a-9a43-0c2d3e4f5a6b";
    let url = frame_url(id);
    if cfg!(target_os = "windows") {
        assert_eq!(url, format!("http://bscap.localhost/frame/{id}"));
    } else {
        assert_eq!(url, format!("bscap://localhost/frame/{id}"));
    }
}

#[test]
fn only_frame_paths_with_an_id_shape_are_accepted() {
    let id = crate::studio::uuid_v4();
    assert_eq!(frame_id_from_path(&format!("/frame/{id}")), Some(id.as_str()));
    for path in [
        "/",
        "/frame/",
        "/frame/abc",
        "/frames/0b7f5f8e-6d3c-4b8a-9a43-0c2d3e4f5a6b",
        "/frame/0b7f5f8e-6d3c-4b8a-9a43-0c2d3e4f5a6b/x",
        "/frame/../../etc/passwd-00000000000000000000000",
        "/frame/0b7f5f8e-6d3c-4b8a-9a43-0c2d3e4f5a6z",
    ] {
        assert_eq!(frame_id_from_path(path), None, "{path}");
    }
}
