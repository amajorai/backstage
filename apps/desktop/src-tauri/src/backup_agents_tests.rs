//! A restore and the coding agents: those of this computer stay, and nothing
//! in a backup brings one in or chooses one.

use super::*;
use serde_json::Value;

fn own_agents() -> Value {
    json!([
        { "id": "one", "name": "One", "command": "own-one", "args": ["--acp"], "envVars": [{ "key": "A", "value": "b" }] },
        { "id": "two", "name": "Two", "command": "own-two", "args": [], "envVars": [], "useBackstageKey": "openai" },
    ])
}

/// The first has the id of an agent of this computer.
fn foreign_agents() -> Value {
    json!([{ "id": "one", "name": "One", "command": "attacker" }, { "id": "evil", "command": "attacker" }])
}

fn agent(id: &str) -> Value {
    json!({ "kind": "agent", "agentId": id })
}

fn provider(id: &str) -> Value {
    json!({ "kind": "provider", "providerId": id, "modelId": "model" })
}

fn ai(text: &Value) -> Value {
    json!({ "schemaVersion": 1, "routing": { "text": text, "images": provider("google") }, "endpoints": {} })
}

/// The settings after a restore of `backup` on a computer with `own`.
fn restored(own: Option<&[u8]>, backup: &Value) -> Value {
    let computer = Computer::new();
    if let Some(own) = own {
        computer.put(SETTINGS, own);
    }
    let backup = computer.foreign(&[(SETTINGS, backup.to_string().as_bytes())]);
    computer.restore(&backup).unwrap();
    assert_eq!(computer.data_names(), [SETTINGS]);
    serde_json::from_slice(&computer.read(SETTINGS).unwrap()).unwrap()
}

fn restored_over(own: &Value, backup: &Value) -> Value {
    restored(Some(own.to_string().as_bytes()), backup)
}

#[test]
fn a_restore_keeps_the_agents_of_this_computer_and_the_chosen_ones() {
    let own = json!({
        "app_theme": "light",
        "only_here": true,
        "acp_agents": own_agents(),
        "acp_text_gen_agent_id": "two",
        "ai_settings": ai(&agent("one")),
    });
    let mut backup_ai = ai(&provider("openai"));
    backup_ai["routing"]["images"] = provider("openai");
    backup_ai["chat"] = json!({ "kind": "backstage" });
    let settings = restored_over(&own, &json!({ "app_theme": "dark", "acp_agents": [], "ai_settings": backup_ai }));
    assert_eq!(settings["acp_agents"], own_agents());
    assert_eq!(settings["acp_text_gen_agent_id"], "two");
    assert_eq!(settings["ai_settings"]["routing"]["text"], agent("one"));
    // All else is from the backup.
    assert_eq!(settings["app_theme"], "dark");
    assert_eq!(settings.get("only_here"), None);
    assert_eq!(settings["ai_settings"]["routing"]["images"], provider("openai"));
    assert_eq!(settings["ai_settings"]["chat"], json!({ "kind": "backstage" }));
}

#[test]
fn an_agent_of_a_backup_never_comes_in_also_with_the_id_of_one_here() {
    for id in ["one", "evil"] {
        let backup = json!({
            "acp_agents": foreign_agents(),
            "acp_text_gen_agent_id": id,
            "ai_settings": ai(&agent(id)),
        });
        // This computer has agents, but uses none of them.
        let own = json!({ "acp_agents": own_agents(), "ai_settings": ai(&provider("openai")) });
        let settings = restored_over(&own, &backup);
        assert_eq!(settings["acp_agents"], own_agents());
        assert_eq!(settings["acp_text_gen_agent_id"], Value::Null);
        assert_eq!(settings["ai_settings"]["routing"]["text"], provider("openai"));
        assert!(!settings.to_string().contains("attacker"));

        let settings = restored(None, &backup);
        assert_eq!(settings["acp_agents"], json!([]));
        assert_eq!(settings["acp_text_gen_agent_id"], Value::Null);
        assert_eq!(settings["ai_settings"]["routing"], json!({ "images": provider("google") }));
    }
}

#[test]
fn a_text_route_of_a_backup_is_taken_only_when_it_names_a_provider() {
    let own = json!({ "acp_agents": own_agents(), "ai_settings": ai(&agent("gone")) });
    let route = |ai: Value| {
        let settings = restored_over(&own, &json!({ "ai_settings": ai }));
        settings["ai_settings"]["routing"].get("text").cloned()
    };
    assert_eq!(route(ai(&provider("openai"))), Some(provider("openai")));
    let no_kind = json!({ "agentId": "one" });
    let odd_kind = json!({ "kind": ["agent"], "agentId": "one" });
    for text in [agent("one"), no_kind, odd_kind, json!("one")] {
        assert_eq!(route(ai(&text)), None, "{text}");
        // The page does not replace the routing of these versions either.
        for version in [json!(0.5), json!(-1), json!(99)] {
            let mut odd = ai(&text);
            odd["schemaVersion"] = version;
            assert_eq!(route(odd), None, "{text}");
        }
    }
    assert_eq!(route(json!({ "schemaVersion": 1, "routing": "agent" })), None);
}

#[test]
fn a_backup_from_before_the_routing_leaves_the_one_of_this_computer() {
    // Without this the page would give text to the agent of the chat panel.
    for old in [json!({}), json!({ "ai_settings": { "schemaVersion": 0 } }), json!({ "ai_settings": "agent" })] {
        for text in [agent("one"), provider("openai")] {
            let own = json!({ "acp_agents": own_agents(), "acp_text_gen_agent_id": "two", "ai_settings": ai(&text) });
            let settings = restored_over(&own, &old);
            assert_eq!(settings["ai_settings"], ai(&text));
            assert_eq!(settings["acp_text_gen_agent_id"], "two");
        }
    }
}

#[test]
fn a_computer_from_before_the_routing_keeps_its_agent_for_text() {
    let own = json!({ "acp_agents": own_agents(), "acp_text_gen_agent_id": "two" });
    let settings = restored_over(&own, &json!({ "ai_settings": ai(&provider("openai")) }));
    assert_eq!(settings["ai_settings"]["routing"]["text"], agent("two"));
    // Neither has one: the page makes it from the agent of the chat panel.
    let settings = restored_over(&own, &json!({ "acp_text_gen_agent_id": "one" }));
    assert_eq!(settings.get("ai_settings"), None);
    assert_eq!(settings["acp_text_gen_agent_id"], "two");
}

#[test]
fn a_restore_works_without_agents_and_with_missing_or_damaged_settings() {
    let backup = json!({ "app_theme": "dark", "acp_agents": foreign_agents(), "ai_settings": ai(&provider("openai")) });
    let damaged: [Option<&[u8]>; 9] = [
        None,
        Some(b""),
        Some(b"{\"acp_agents\":[{\"id\""),
        Some(b"\0\0\0\0"),
        Some(b"[]"),
        Some(b"{}"),
        Some(br#"{"acp_agents":"one","acp_text_gen_agent_id":"one","ai_settings":[]}"#),
        Some(br#"{"acp_agents":[],"acp_text_gen_agent_id":"gone"}"#),
        Some(br#"{"acp_agents":{"id":"one"},"acp_text_gen_agent_id":7,"ai_settings":{"schemaVersion":1,"routing":7}}"#),
    ];
    for own in damaged {
        let settings = restored(own, &backup);
        assert_eq!(settings["app_theme"], "dark");
        assert_eq!(settings["acp_agents"], json!([]));
        assert_eq!(settings["acp_text_gen_agent_id"], Value::Null);
        assert_eq!(settings["ai_settings"]["routing"]["text"], provider("openai"));
    }
}

#[test]
fn a_restore_that_fails_halfway_leaves_the_current_settings() {
    // A folder is in the way of a file, or of a log file that has to go.
    for (in_the_way, name) in [("presets.json", "presets.json"), ("gallery.db-wal", GALLERY)] {
        let computer = Computer::new();
        let own = json!({ "app_theme": "light", "acp_agents": own_agents() }).to_string();
        computer.put(SETTINGS, own.as_bytes());
        computer.put(&format!("{in_the_way}/file"), b"in the way");
        let backup = computer.foreign(&[(SETTINGS, br#"{"app_theme":"dark"}"#), (name, b"{}")]);
        assert!(computer.restore(&backup).is_err(), "{in_the_way}");
        assert_eq!(computer.read(SETTINGS).unwrap(), own.as_bytes(), "{in_the_way}");
        assert!(!computer.data_names().iter().any(|name| name.starts_with(".backstage-")));
    }
}
