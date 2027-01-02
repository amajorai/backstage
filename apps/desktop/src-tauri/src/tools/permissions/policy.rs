//! The policy: which caller may do what, read from and merged into the settings.

use super::*;

pub(super) const CLASSES: [Class; 5] = [
    Class::Read,
    Class::Write,
    Class::Destructive,
    Class::Capture,
    Class::Share,
];

/// Settings key of a caller kind (`Caller::kind`).
pub(super) fn caller_key(kind: &str) -> &'static str {
    if kind == "in-app" {
        "inApp"
    } else {
        "external"
    }
}

pub(super) fn default_mode(caller_kind: &str, class: Class) -> Mode {
    match (caller_kind, class) {
        (_, Class::Capture | Class::Share) => Mode::Ask,
        ("in-app", _) => Mode::Allow,
        (_, Class::Destructive) => Mode::Ask,
        _ => Mode::Allow,
    }
}

/// The floor no setting can go below.
pub(super) fn clamp_mode(class: Class, mode: Mode) -> Mode {
    if class == Class::Capture && mode == Mode::Allow {
        Mode::Ask
    } else {
        mode
    }
}

/// The effective mode for one (caller kind, class), given the stored policy
/// (any JSON, also none). Unknown or missing values fall back to the default.
pub fn mode_from_policy(stored: Option<&Value>, caller_kind: &str, class: Class) -> Mode {
    let chosen = stored
        .and_then(|policy| policy.get(caller_key(caller_kind)))
        .and_then(|per_caller| per_caller.get(class.key()))
        .and_then(|value| value.as_str())
        .and_then(Mode::parse)
        .unwrap_or_else(|| default_mode(caller_kind, class));
    clamp_mode(class, chosen)
}

/// The whole effective policy, for the settings page.
pub fn effective_policy(stored: Option<&Value>) -> Value {
    let mut out = Map::new();
    out.insert("schemaVersion".to_string(), json!(POLICY_SCHEMA_VERSION));
    for kind in ["external", "in-app"] {
        let mut per_caller = Map::new();
        for class in CLASSES {
            per_caller.insert(
                class.key().to_string(),
                json!(mode_from_policy(stored, kind, class).as_str()),
            );
        }
        out.insert(caller_key(kind).to_string(), Value::Object(per_caller));
    }
    Value::Object(out)
}

/// Writes the wanted modes into the stored policy object and keeps every
/// key this version does not know (data versioning: nothing is dropped).
pub fn merge_policy(stored: Option<&Value>, wanted: &Value) -> Result<Value, String> {
    let mut out = match stored {
        Some(Value::Object(map)) => map.clone(),
        _ => Map::new(),
    };
    out.insert("schemaVersion".to_string(), json!(POLICY_SCHEMA_VERSION));
    for kind in ["external", "in-app"] {
        let key = caller_key(kind);
        let Some(wanted_caller) = wanted.get(key) else {
            continue;
        };
        let mut per_caller = match out.get(key) {
            Some(Value::Object(map)) => map.clone(),
            _ => Map::new(),
        };
        for class in CLASSES {
            let Some(value) = wanted_caller.get(class.key()) else {
                continue;
            };
            let mode = value
                .as_str()
                .and_then(Mode::parse)
                .ok_or_else(|| format!("{key}.{} must be allow, ask or deny", class.key()))?;
            per_caller.insert(
                class.key().to_string(),
                json!(clamp_mode(class, mode).as_str()),
            );
        }
        out.insert(key.to_string(), Value::Object(per_caller));
    }
    Ok(Value::Object(out))
}
