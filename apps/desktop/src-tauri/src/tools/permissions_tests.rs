//! Tests of who may run which tool.

use super::*;

#[test]
fn defaults_ask_external_callers_for_destructive_tools_only() {
    assert_eq!(mode_from_policy(None, "external", Class::Read), Mode::Allow);
    assert_eq!(mode_from_policy(None, "external", Class::Write), Mode::Allow);
    assert_eq!(mode_from_policy(None, "external", Class::Destructive), Mode::Ask);
    assert_eq!(mode_from_policy(None, "in-app", Class::Destructive), Mode::Allow);
}

#[test]
fn a_capture_always_asks_whatever_the_settings_say() {
    let lax = json!({
        "external": { "capture": "allow", "destructive": "allow" },
        "inApp": { "capture": "allow" }
    });
    assert_eq!(mode_from_policy(None, "external", Class::Capture), Mode::Ask);
    assert_eq!(mode_from_policy(None, "in-app", Class::Capture), Mode::Ask);
    assert_eq!(mode_from_policy(Some(&lax), "external", Class::Capture), Mode::Ask);
    assert_eq!(mode_from_policy(Some(&lax), "in-app", Class::Capture), Mode::Ask);
    assert_eq!(mode_from_policy(Some(&lax), "external", Class::Destructive), Mode::Allow);
    let strict = json!({ "external": { "capture": "deny" } });
    assert_eq!(mode_from_policy(Some(&strict), "external", Class::Capture), Mode::Deny);
}

#[test]
fn sharing_pictures_asks_until_the_user_allows_it() {
    for caller in ["external", "in-app"] {
        assert_eq!(mode_from_policy(None, caller, Class::Share), Mode::Ask);
    }
    let allowed = json!({ "external": { "share": "allow", "read": "allow" } });
    assert_eq!(mode_from_policy(Some(&allowed), "external", Class::Share), Mode::Allow);
    assert_eq!(mode_from_policy(Some(&allowed), "in-app", Class::Share), Mode::Ask);
    let tool = super::super::all_tools()
        .iter()
        .find(|tool| tool.name == "backstage_show_reference_still")
        .expect("tool");
    assert_eq!(Class::of(tool), Class::Share);
}

#[test]
fn garbage_in_the_settings_falls_back_to_the_defaults() {
    for bad in [json!("x"), json!({ "external": 5 }), json!({ "external": { "destructive": "yes" } })] {
        assert_eq!(mode_from_policy(Some(&bad), "external", Class::Destructive), Mode::Ask);
        assert_eq!(mode_from_policy(Some(&bad), "external", Class::Read), Mode::Allow);
    }
}

#[test]
fn merging_keeps_unknown_keys_and_refuses_unknown_modes() {
    let stored = json!({
        "schemaVersion": 1,
        "futureKey": { "kept": true },
        "external": { "read": "allow", "futureClass": "ask" }
    });
    let merged = merge_policy(
        Some(&stored),
        &json!({ "external": { "write": "ask", "capture": "allow" } }),
    )
    .expect("valid policy");
    assert_eq!(merged["futureKey"]["kept"], true);
    assert_eq!(merged["external"]["futureClass"], "ask");
    assert_eq!(merged["external"]["read"], "allow");
    assert_eq!(merged["external"]["write"], "ask");
    // The floor is applied on the way in as well.
    assert_eq!(merged["external"]["capture"], "ask");
    assert!(merge_policy(None, &json!({ "inApp": { "read": "maybe" } })).is_err());
}

#[test]
fn the_effective_policy_lists_every_class_for_both_callers() {
    let policy = effective_policy(None);
    for caller in ["external", "inApp"] {
        for class in CLASSES {
            assert!(policy[caller][class.key()].is_string(), "{caller}.{}", class.key());
        }
    }
    assert_eq!(policy["external"]["destructive"], "ask");
    assert_eq!(policy["inApp"]["capture"], "ask");
}

#[test]
fn summaries_cut_long_strings() {
    let long = "A".repeat(5000);
    let summary = summarize_arguments(&json!({ "source": { "base64": long }, "x": 4 }));
    assert!(summary.chars().count() < 1100);
    assert!(summary.contains("5000 characters"));
    assert!(summary.contains("\"x\": 4"));
}

#[test]
fn prompts_are_bounded_and_refusals_cool_down() {
    let state = PermissionState::new();
    let tool = super::super::all_tools()
        .iter()
        .find(|tool| tool.name == "backstage_remove_layer")
        .expect("tool");
    let mut receivers = Vec::new();
    for _ in 0..MAX_PENDING_PROMPTS {
        receivers.push(
            state
                .open(&Caller::External, tool, Class::Destructive, &json!({}))
                .expect("prompt"),
        );
    }
    assert!(state.open(&Caller::External, tool, Class::Destructive, &json!({})).is_none());
    assert_eq!(state.pending_requests().len(), MAX_PENDING_PROMPTS);

    let key = ("external".to_string(), tool.name.clone());
    assert!(!state.is_cooling(&key));
    state.start_cooldown(key.clone());
    assert!(state.is_cooling(&key));
    assert!(!state.is_cooling(&("in-app".to_string(), tool.name.clone())));
}
