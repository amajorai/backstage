use super::*;

fn url(raw: &str) -> Url {
    Url::parse(raw).expect("test URL parses")
}

const PARAKEET_FILE: &str = "https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx/resolve/e5356bf6e24bdb7a269536b0e9e7869bc034b893/vocab.txt";

#[test]
fn a_request_may_start_at_hugging_face() {
    assert!(start_url(PARAKEET_FILE).is_some());
    assert!(start_url("https://hf.co/owner/repo/resolve/main/model.onnx").is_some());
    // The default port, written out, is the default port.
    assert!(start_url("https://huggingface.co:443/owner/repo").is_some());
}

#[test]
fn a_request_may_not_start_anywhere_else() {
    for raw in [
        "https://example.com/model.onnx",
        "https://huggingface.co.example.com/x",
        "https://evilhuggingface.co/x",
        "https://huggingface.co./x",
        "https://cdn-lfs.hf.co/repos/x",
        "https://cas-bridge.xethub.hf.co/x",
        "https://us.i.posthog.com/i/v0/e/",
        "https://1.2.3.4/x",
        "https://[::1]/x",
        "file:///C:/models/x.onnx",
        "data:text/plain,x",
        "not a url",
        "",
    ] {
        assert!(start_url(raw).is_none(), "{raw}");
    }
}

#[test]
fn plain_http_is_refused() {
    assert!(start_url("http://huggingface.co/owner/repo/resolve/main/x").is_none());
    assert!(start_url("http://hf.co/x").is_none());
    assert!(!may_redirect_to(&url("http://cdn-lfs.hf.co/x")));
    assert!(redirect_decision(&url("http://cdn-lfs-us-1.hf.co/x"), 1).is_err());
}

#[test]
fn ports_credentials_and_long_urls_are_refused() {
    assert!(start_url("https://huggingface.co:8443/x").is_none());
    assert!(start_url("https://user:pass@huggingface.co/x").is_none());
    assert!(start_url("https://user@huggingface.co/x").is_none());
    assert!(start_url("https://huggingface.co/x#part").is_none());
    let long = format!("https://huggingface.co/{}", "a".repeat(MAX_URL_BYTES));
    assert!(start_url(&long).is_none());
    assert!(!may_redirect_to(&url("https://cdn-lfs.hf.co:444/x")));
    assert!(!may_redirect_to(&url("https://user@cdn-lfs.hf.co/x")));
}

#[test]
fn a_redirect_may_go_to_the_hugging_face_storage_hosts() {
    for raw in [
        "https://huggingface.co/api/resolve-cache/x",
        "https://cdn-lfs.huggingface.co/repos/x",
        "https://cdn-lfs.hf.co/repos/x",
        "https://cdn-lfs-us-1.hf.co/repos/x",
        "https://cdn-lfs-eu-1.hf.co/repos/x",
        "https://cas-bridge.xethub.hf.co/xet-bridge-us/x",
        "https://hf.co/x",
    ] {
        assert!(may_redirect_to(&url(raw)), "{raw}");
        assert_eq!(redirect_decision(&url(raw), 1), Ok(()), "{raw}");
    }
}

#[test]
fn a_redirect_to_a_foreign_host_is_refused() {
    for raw in [
        "https://example.com/model.onnx",
        "https://huggingface.co.example.com/x",
        "https://evilhf.co/x",
        "https://hf.co.evil.example/x",
        "https://s3.amazonaws.com/x",
        "https://127.0.0.1/x",
        "https://[::1]/x",
    ] {
        assert!(!may_redirect_to(&url(raw)), "{raw}");
        assert_eq!(redirect_decision(&url(raw), 1), Err(ERR_REDIRECT_HOST), "{raw}");
    }
}

#[test]
fn a_redirect_chain_is_bounded() {
    let next = url("https://cdn-lfs.hf.co/x");
    assert_eq!(redirect_decision(&next, MAX_REDIRECTS), Ok(()));
    assert_eq!(
        redirect_decision(&next, MAX_REDIRECTS + 1),
        Err(ERR_TOO_MANY_REDIRECTS)
    );
}

#[test]
fn a_stream_may_ask_for_the_model_api_and_repository_files() {
    for raw in [
        PARAKEET_FILE,
        "https://huggingface.co/desert-ant-labs/uhm/resolve/main/uhm.tflite",
        "https://huggingface.co/owner/repo/resolve/0123abc/onnx/model.onnx",
        "https://huggingface.co/api/models/desert-ant-labs/uhm",
        "https://huggingface.co/api/models/desert-ant-labs/uhm/tree/0123abc?recursive=true",
        "https://hf.co/api/models/owner/repo/revision/main",
    ] {
        let start = start_url(raw).expect("a Hugging Face URL");
        assert!(may_stream(&start), "{raw}");
    }
}

#[test]
fn a_stream_may_not_ask_for_anything_else_on_hugging_face() {
    for raw in [
        "https://huggingface.co/",
        "https://huggingface.co/api/models",
        "https://huggingface.co/api/models/",
        "https://huggingface.co/api/whoami-v2",
        "https://huggingface.co/api/datasets/owner/data",
        "https://huggingface.co/api/spaces/owner/space",
        "https://huggingface.co/datasets/owner/data/resolve/main/x.csv",
        "https://huggingface.co/spaces/owner/space",
        "https://huggingface.co/owner/repo",
        "https://huggingface.co/owner/repo/blob/main/x",
        "https://huggingface.co/owner/repo/resolve/main",
        "https://huggingface.co/owner/repo/resolve/main/",
        "https://huggingface.co/owner/repo/resolve/main/a//b",
        "https://huggingface.co/owner/repo/resolve/main/..%2F..%2Fapi%2Fwhoami-v2",
        "https://huggingface.co/owner/repo/resolve/%2E%2E/x",
        "https://huggingface.co/.hidden/repo/resolve/main/x",
        "https://huggingface.co/api/models/owner/repo%2F..%2F..",
        "https://huggingface.co/login",
    ] {
        let start = start_url(raw).expect("a Hugging Face URL");
        assert!(!may_stream(&start), "{raw}");
    }
}

#[test]
fn a_refusal_never_repeats_the_url() {
    for reason in [ERR_REDIRECT_HOST, ERR_TOO_MANY_REDIRECTS] {
        assert!(!reason.contains("http"), "{reason}");
    }
}
