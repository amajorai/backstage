use super::*;

const COMMIT: &str = "e5356bf6e24bdb7a269536b0e9e7869bc034b893";

fn file_of(raw: &str) -> Option<ModelFile> {
    model_file(&Url::parse(raw).expect("test URL parses"))
}

#[test]
fn a_pinned_file_maps_to_its_place_in_the_cache() {
    let raw = format!("https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx/resolve/{COMMIT}/encoder-model.int8.onnx");
    let file = file_of(&raw).expect("pinned file");
    assert_eq!(file.owner, "ysdede");
    assert_eq!(file.repo, "parakeet-tdt-0.6b-v3-onnx");
    assert_eq!(file.revision, COMMIT);
    assert_eq!(file.file, vec!["encoder-model.int8.onnx".to_string()]);
    let root = Path::new("data").join("models").join("hf");
    assert_eq!(
        file.location(&root),
        root.join("ysdede")
            .join("parakeet-tdt-0.6b-v3-onnx")
            .join(COMMIT)
            .join("encoder-model.int8.onnx")
    );
}

#[test]
fn a_file_in_a_subfolder_keeps_its_folders() {
    let raw = format!("https://hf.co/owner/repo/resolve/{COMMIT}/onnx/model.onnx");
    let file = file_of(&raw).expect("file in a subfolder");
    assert_eq!(file.file, vec!["onnx".to_string(), "model.onnx".to_string()]);
}

#[test]
fn a_file_not_pinned_to_a_commit_is_not_kept() {
    for raw in [
        "https://huggingface.co/owner/repo/resolve/main/model.onnx".to_string(),
        "https://huggingface.co/owner/repo/resolve/v1.0/model.onnx".to_string(),
        format!("https://huggingface.co/owner/repo/resolve/{}/model.onnx", COMMIT.to_uppercase()),
        format!("https://huggingface.co/owner/repo/resolve/{}/model.onnx", &COMMIT[..39]),
    ] {
        assert_eq!(file_of(&raw), None, "{raw}");
    }
}

#[test]
fn a_url_that_could_leave_the_cache_folder_is_refused() {
    for raw in [
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/..%2Fx"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/.hidden"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/a%5Cb"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/C:x"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/a//b"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/a/b/c/d/e"),
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/x?download=true"),
        format!("https://huggingface.co/owner/repo/blob/{COMMIT}/x"),
        format!("https://huggingface.co/owner/resolve/{COMMIT}/x"),
        format!("https://huggingface.co/%2E%2E/repo/resolve/{COMMIT}/x"),
    ] {
        assert_eq!(file_of(&raw), None, "{raw}");
    }
}

#[test]
fn a_windows_device_name_is_refused_in_any_case_and_with_any_extension() {
    for name in [
        "CON", "con", "Prn", "aux", "NUL", "nul.onnx", "COM1", "com9.txt", "LPT1", "lpt5.tar.gz",
        "Aux.json",
    ] {
        assert!(!is_safe_segment(name), "{name}");
    }
    for raw in [
        format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/nul.onnx"),
        format!("https://huggingface.co/con/repo/resolve/{COMMIT}/x"),
        format!("https://huggingface.co/owner/COM3/resolve/{COMMIT}/x"),
    ] {
        assert_eq!(file_of(&raw), None, "{raw}");
    }
    assert_eq!(repo_folder(Path::new("cache"), "owner/aux"), None);
}

#[test]
fn a_name_like_a_device_name_but_longer_is_kept() {
    for name in ["console", "com10", "lpt0", "nullable.onnx", "auxiliary", "com", "a.con", "prn-model"] {
        assert!(is_safe_segment(name), "{name}");
    }
}

#[test]
fn a_name_ending_in_a_dot_or_a_space_is_refused() {
    for name in ["model.", "model..", "model ", "x. "] {
        assert!(!is_safe_segment(name), "{name:?}");
    }
    let raw = format!("https://huggingface.co/owner/repo/resolve/{COMMIT}/model.onnx.");
    assert_eq!(file_of(&raw), None);
}

#[test]
fn lowercase_hex_has_its_exact_length_and_alphabet() {
    assert!(is_lower_hex(COMMIT, 40));
    assert!(is_lower_hex("0123456789abcdef", 16));
    assert!(!is_lower_hex(COMMIT, 39));
    assert!(!is_lower_hex(&COMMIT.to_uppercase(), 40));
    assert!(!is_lower_hex("0123456789abcdeg", 16));
    assert!(!is_lower_hex("", 1));
    assert!(is_lower_hex("", 0));
}

#[test]
fn a_part_file_sits_next_to_the_finished_one() {
    let location = Path::new("cache").join("model.onnx");
    assert_eq!(
        part_location(&location),
        Path::new("cache").join("model.onnx.part")
    );
}

#[test]
fn a_repo_folder_needs_a_safe_owner_and_name() {
    let root = Path::new("cache");
    assert_eq!(
        repo_folder(root, "ysdede/parakeet-tdt-0.6b-v3-onnx"),
        Some(root.join("ysdede").join("parakeet-tdt-0.6b-v3-onnx"))
    );
    for repo_id in ["", "owner", "../repo", "owner/..", "owner/repo/extra", "owner/", "/repo"] {
        assert_eq!(repo_folder(root, repo_id), None, "{repo_id}");
    }
}

#[test]
fn the_cache_sits_under_models_hf() {
    let app_data = Path::new("data");
    assert_eq!(cache_root(app_data), app_data.join("models").join("hf"));
}
