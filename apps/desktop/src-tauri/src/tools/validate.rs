//! Minimal JSON Schema check for tool arguments.
//!
//! Hand-written on purpose: it covers exactly the keywords the tool manifests
//! use, with no new crate. Supported: `type` (object, array, string, number,
//! integer, boolean, null), `properties`, `required`,
//! `additionalProperties: false`, `enum`, `minimum`, `maximum`, `minLength`,
//! `maxLength`, `items`, `minItems`, `maxItems`. `description` and `default`
//! are ignored. A bun test (`agent-tools/__tests__/manifest.test.ts`) fails
//! when a manifest uses any other keyword, so nothing is skipped silently.

use serde_json::Value;

const MAX_DEPTH: usize = 16;

/// Checks `value` against `schema`. The error names the offending path in
/// words a model can act on.
pub fn validate(schema: &Value, value: &Value) -> Result<(), String> {
    check(schema, value, "arguments", 0)
}

fn type_name(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn is_integer(value: &Value) -> bool {
    match value {
        Value::Number(number) => {
            number.is_i64()
                || number.is_u64()
                || number
                    .as_f64()
                    .map(|f| f.is_finite() && f.fract() == 0.0)
                    .unwrap_or(false)
        }
        _ => false,
    }
}

fn type_matches(expected: &str, value: &Value) -> bool {
    match expected {
        "object" => value.is_object(),
        "array" => value.is_array(),
        "string" => value.is_string(),
        "number" => value.is_number(),
        "integer" => is_integer(value),
        "boolean" => value.is_boolean(),
        "null" => value.is_null(),
        // An unknown type name refuses everything: fail closed.
        _ => false,
    }
}

fn check(schema: &Value, value: &Value, path: &str, depth: usize) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Err(format!("{path}: nested too deep"));
    }
    let Some(schema) = schema.as_object() else {
        return Ok(());
    };

    if let Some(expected) = schema.get("type").and_then(|t| t.as_str()) {
        if !type_matches(expected, value) {
            return Err(format!(
                "{path}: expected {expected}, got {}",
                type_name(value)
            ));
        }
    }

    if let Some(options) = schema.get("enum").and_then(|e| e.as_array()) {
        if !options.iter().any(|option| option == value) {
            let listed: Vec<String> = options.iter().map(|option| option.to_string()).collect();
            return Err(format!("{path}: must be one of {}", listed.join(", ")));
        }
    }

    match value {
        Value::Number(number) => {
            let actual = number.as_f64().unwrap_or(f64::NAN);
            if let Some(minimum) = schema.get("minimum").and_then(|m| m.as_f64()) {
                // Written so that NaN fails the check.
                if !(actual >= minimum) {
                    return Err(format!("{path}: must be at least {minimum}"));
                }
            }
            if let Some(maximum) = schema.get("maximum").and_then(|m| m.as_f64()) {
                if !(actual <= maximum) {
                    return Err(format!("{path}: must be at most {maximum}"));
                }
            }
        }
        Value::String(text) => {
            if let Some(min_length) = schema.get("minLength").and_then(|m| m.as_u64()) {
                if (text.chars().count() as u64) < min_length {
                    return Err(format!(
                        "{path}: must have at least {min_length} characters"
                    ));
                }
            }
            if let Some(max_length) = schema.get("maxLength").and_then(|m| m.as_u64()) {
                // Bytes are an upper bound for characters, so the cheap test
                // settles almost every case.
                if (text.len() as u64) > max_length && (text.chars().count() as u64) > max_length {
                    return Err(format!(
                        "{path}: must have at most {max_length} characters"
                    ));
                }
            }
        }
        Value::Array(items) => {
            if let Some(min_items) = schema.get("minItems").and_then(|m| m.as_u64()) {
                if (items.len() as u64) < min_items {
                    return Err(format!("{path}: must have at least {min_items} items"));
                }
            }
            if let Some(max_items) = schema.get("maxItems").and_then(|m| m.as_u64()) {
                if (items.len() as u64) > max_items {
                    return Err(format!("{path}: must have at most {max_items} items"));
                }
            }
            if let Some(item_schema) = schema.get("items") {
                for (index, item) in items.iter().enumerate() {
                    check(item_schema, item, &format!("{path}[{index}]"), depth + 1)?;
                }
            }
        }
        Value::Object(map) => {
            if let Some(required) = schema.get("required").and_then(|r| r.as_array()) {
                for key in required {
                    if let Some(key) = key.as_str() {
                        if !map.contains_key(key) {
                            return Err(format!("{path}: missing required property \"{key}\""));
                        }
                    }
                }
            }
            let properties = schema.get("properties").and_then(|p| p.as_object());
            let closed = schema.get("additionalProperties") == Some(&Value::Bool(false));
            for (key, child) in map {
                match properties.and_then(|p| p.get(key)) {
                    Some(child_schema) => {
                        check(child_schema, child, &format!("{path}.{key}"), depth + 1)?;
                    }
                    None => {
                        if closed {
                            return Err(format!("{path}: unknown property \"{key}\""));
                        }
                    }
                }
            }
        }
        _ => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn schema() -> Value {
        json!({
            "type": "object",
            "properties": {
                "layerId": { "type": "string", "minLength": 1, "maxLength": 8 },
                "direction": { "type": "string", "enum": ["up", "down"] },
                "width": { "type": "integer", "minimum": 16, "maximum": 8192 },
                "opacity": { "type": "number", "minimum": 0, "maximum": 1 },
                "ids": { "type": "array", "items": { "type": "string" }, "maxItems": 2 },
                "updates": {
                    "type": "object",
                    "properties": { "x": { "type": "number" } },
                    "required": [],
                    "additionalProperties": false
                }
            },
            "required": ["layerId"],
            "additionalProperties": false
        })
    }

    #[test]
    fn accepts_a_valid_call() {
        let args = json!({ "layerId": "abc", "direction": "up", "width": 1280, "opacity": 0.5,
            "ids": ["a", "b"], "updates": { "x": 4 } });
        assert_eq!(validate(&schema(), &args), Ok(()));
    }

    #[test]
    fn refuses_missing_required_and_unknown_properties() {
        assert!(validate(&schema(), &json!({})).unwrap_err().contains("layerId"));
        let err = validate(&schema(), &json!({ "layerId": "a", "type": "group" })).unwrap_err();
        assert!(err.contains("unknown property"));
        let err = validate(&schema(), &json!({ "layerId": "a", "updates": { "id": "x" } })).unwrap_err();
        assert!(err.contains("arguments.updates"));
    }

    #[test]
    fn refuses_wrong_types_ranges_and_enums() {
        assert!(validate(&schema(), &json!({ "layerId": 5 })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "" })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "123456789" })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "direction": "left" })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "width": 12.5 })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "width": 8 })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "opacity": 1.5 })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "ids": ["a", "b", "c"] })).is_err());
        assert!(validate(&schema(), &json!({ "layerId": "a", "ids": [1] })).is_err());
        assert!(validate(&schema(), &json!("not an object")).is_err());
    }

    #[test]
    fn integer_accepts_whole_floats() {
        assert_eq!(validate(&schema(), &json!({ "layerId": "a", "width": 1280.0 })), Ok(()));
    }
}
