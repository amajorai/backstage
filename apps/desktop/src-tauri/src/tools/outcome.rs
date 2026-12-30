//! What a tool call gives back, and the checks on what the webview answers.

use super::*;

/// What a tool call produced: MCP content blocks, an optional structured
/// object, and whether the tool failed.
#[derive(Clone, Debug, PartialEq)]
pub struct ToolOutcome {
    /// `{ "type": "text", "text" }` and `{ "type": "image", "data", "mimeType" }`.
    pub content: Vec<Value>,
    pub structured: Option<Value>,
    pub is_error: bool,
}

impl ToolOutcome {
    pub fn error(message: impl Into<String>) -> Self {
        Self {
            content: vec![json!({ "type": "text", "text": message.into() })],
            structured: None,
            is_error: true,
        }
    }

    /// A successful result that is one JSON object: sent as
    /// `structuredContent`, and as a text block for clients that read only text.
    pub fn object(value: Value) -> Self {
        let text = value.to_string();
        Self {
            content: vec![json!({ "type": "text", "text": text })],
            structured: if value.is_object() { Some(value) } else { None },
            is_error: false,
        }
    }

    /// The `result` of an MCP `tools/call` response.
    pub fn to_mcp(&self) -> Value {
        let mut result = json!({ "content": self.content, "isError": self.is_error });
        if let (Some(structured), Some(map)) = (&self.structured, result.as_object_mut()) {
            map.insert("structuredContent".to_string(), structured.clone());
        }
        result
    }

    /// Reads the outcome the webview handed to `agent_tool_result`. Anything
    /// that is not a well-formed, bounded outcome becomes an error: the
    /// webview is ours, but what reaches an agent is checked all the same.
    pub fn from_webview(raw: &Value) -> Self {
        let unreadable = || Self::error("The tool returned a result Backstage could not read");
        let Some(object) = raw.as_object() else {
            return unreadable();
        };
        let Some(blocks) = object.get("content").and_then(|c| c.as_array()) else {
            return unreadable();
        };
        if blocks.len() > MAX_CONTENT_BLOCKS {
            return Self::error("The tool returned too many content blocks");
        }
        let mut content = Vec::with_capacity(blocks.len());
        let mut total = 0usize;
        for block in blocks {
            match block.get("type").and_then(|t| t.as_str()) {
                Some("text") => {
                    let Some(text) = block.get("text").and_then(|t| t.as_str()) else {
                        return unreadable();
                    };
                    if text.len() > MAX_TEXT_BYTES {
                        return Self::error("The tool returned too much text");
                    }
                    total += text.len();
                    content.push(json!({ "type": "text", "text": text }));
                }
                Some("image") => {
                    let data = block.get("data").and_then(|d| d.as_str()).unwrap_or("");
                    let mime = block.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
                    if data.is_empty() || !is_base64(data) || !ALLOWED_IMAGE_TYPES.contains(&mime) {
                        return unreadable();
                    }
                    if data.len() > MAX_IMAGE_BASE64_BYTES {
                        return Self::error("The tool returned an image that is too large");
                    }
                    total += data.len();
                    content.push(json!({ "type": "image", "data": data, "mimeType": mime }));
                }
                _ => return unreadable(),
            }
        }
        if total > MAX_RESULT_BYTES {
            return Self::error("The tool returned a result that is too large");
        }
        let structured = object
            .get("structuredContent")
            .filter(|value| value.is_object())
            .cloned();
        let is_error = object
            .get("isError")
            .and_then(|flag| flag.as_bool())
            .unwrap_or(false);
        Self {
            content,
            structured,
            is_error,
        }
    }
}

pub(super) fn is_base64(data: &str) -> bool {
    data.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
}
