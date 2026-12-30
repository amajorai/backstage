//! Tests of the tool registry.

use super::*;

#[test]
fn every_manifest_parses() {
    for source in MANIFESTS {
        parse_manifest(source).expect("manifest must parse");
    }
    assert!(all_tools().iter().any(|tool| tool.name == "backstage_get_editor_state"));
}

#[test]
fn tool_names_are_unique_and_well_formed() {
    let mut seen = HashSet::new();
    for source in MANIFESTS {
        for tool in parse_manifest(source).expect("manifest must parse") {
            assert!(is_valid_tool_name(&tool.name), "bad name {}", tool.name);
            assert!(seen.insert(tool.name.clone()), "duplicate {}", tool.name);
        }
    }
}

#[test]
fn every_schema_is_a_closed_object_that_accepts_its_own_shape() {
    for tool in all_tools() {
        let schema = &tool.input_schema;
        assert_eq!(schema["type"], "object", "{}", tool.name);
        assert_eq!(schema["additionalProperties"], false, "{}", tool.name);
        let required = schema["required"].as_array().cloned().unwrap_or_default();
        if required.is_empty() {
            assert_eq!(validate::validate(schema, &json!({})), Ok(()), "{}", tool.name);
        } else {
            assert!(validate::validate(schema, &json!({})).is_err(), "{}", tool.name);
        }
        assert!(
            validate::validate(schema, &json!({ "__not_a_property__": 1 })).is_err(),
            "{}",
            tool.name
        );
    }
}

#[test]
fn every_rust_tool_has_a_handler() {
    for tool in all_tools() {
        if tool.executor == Executor::Rust {
            assert!(rust_handler(&tool.name).is_some(), "{}", tool.name);
        }
    }
}

#[test]
fn capture_tools_are_never_read_only() {
    for tool in all_tools() {
        if tool.confirm == Confirm::Capture {
            assert_ne!(tool.risk, Risk::Read, "{}", tool.name);
        }
    }
}

#[test]
fn optional_domains_are_off_until_the_webview_binds_them() {
    let tools = ToolsState::new();
    assert!(tools.lookup("backstage_get_editor_state").is_some());
    for tool in all_tools() {
        if OPTIONAL_DOMAINS.contains(&tool.domain.as_str()) {
            assert!(tools.lookup(&tool.name).is_none(), "{}", tool.name);
        }
    }
    let available = tools.set_optional_domains(&[
        "video".to_string(),
        "not-a-domain".to_string(),
    ]);
    assert_eq!(available, vec!["image".to_string(), "video".to_string()]);
    tools.set_optional_domains(&[]);
    assert!(!tools.domain_available("video"));
}

#[test]
fn unknown_tools_are_not_found() {
    let tools = ToolsState::new();
    assert!(tools.lookup("backstage_nope").is_none());
    assert!(tools.lookup("").is_none());
}

#[test]
fn webview_outcomes_are_checked() {
    let good = ToolOutcome::from_webview(&json!({
        "content": [
            { "type": "text", "text": "ok" },
            { "type": "image", "data": "aGVsbG8=", "mimeType": "image/png" }
        ],
        "structuredContent": { "success": true },
        "isError": false
    }));
    assert!(!good.is_error);
    assert_eq!(good.content.len(), 2);
    assert_eq!(good.to_mcp()["structuredContent"]["success"], true);

    let not_an_object = ToolOutcome::from_webview(&json!("text"));
    assert!(not_an_object.is_error);
    let bad_mime = ToolOutcome::from_webview(&json!({
        "content": [{ "type": "image", "data": "aGVsbG8=", "mimeType": "image/svg+xml" }]
    }));
    assert!(bad_mime.is_error);
    let bad_data = ToolOutcome::from_webview(&json!({
        "content": [{ "type": "image", "data": "not base64!", "mimeType": "image/png" }]
    }));
    assert!(bad_data.is_error);
    let unknown_block = ToolOutcome::from_webview(&json!({
        "content": [{ "type": "resource", "uri": "file:///etc/passwd" }]
    }));
    assert!(unknown_block.is_error);
    let structured_not_object = ToolOutcome::from_webview(&json!({
        "content": [], "structuredContent": [1, 2]
    }));
    assert_eq!(structured_not_object.structured, None);
    assert!(structured_not_object.to_mcp().get("structuredContent").is_none());
}

#[test]
fn a_failed_tool_says_so() {
    let failed = ToolOutcome::from_webview(&json!({
        "content": [{ "type": "text", "text": "Layer not found" }],
        "isError": true
    }));
    assert_eq!(failed.to_mcp()["isError"], true);
    assert_eq!(ToolOutcome::error("x").to_mcp()["isError"], true);
    assert_eq!(ToolOutcome::object(json!({ "a": 1 })).to_mcp()["isError"], false);
}

#[test]
fn slots_are_bounded_and_returned() {
    let tools = ToolsState::new();
    let mut held = Vec::new();
    for _ in 0..MAX_IN_FLIGHT_CALLS {
        held.push(tools.acquire_slot().expect("slot"));
    }
    assert!(tools.acquire_slot().is_none());
    held.pop();
    assert!(tools.acquire_slot().is_some());
}
