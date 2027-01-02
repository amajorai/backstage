//! The tools of the manifests, and who may call and run them.

use super::*;

/// Who is calling a tool. Decided by which token the request carried.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Caller {
    /// Holder of the per-install token (Claude Code, an SDK script, Ryu).
    External,
    /// An agent process that the in-app chat started and handed a
    /// short-lived token for one session.
    InApp { label: String },
}

impl Caller {
    /// Stable name for policies, prompts and the audit log.
    pub fn kind(&self) -> &'static str {
        match self {
            Caller::External => "external",
            Caller::InApp { .. } => "in-app",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Executor {
    /// The handler lives in the webview (`src/lib/agent-tools`).
    Webview,
    /// The handler lives in Rust (`rust_handler`).
    Rust,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Risk {
    Read,
    Write,
    Destructive,
}

impl Risk {
    pub fn as_str(self) -> &'static str {
        match self {
            Risk::Read => "read",
            Risk::Write => "write",
            Risk::Destructive => "destructive",
        }
    }
}

/// What decides whether the user is asked before a tool runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Confirm {
    /// The policy for the tool's `risk`.
    #[default]
    Risk,
    /// The tool starts a capture of the screen, a window, the camera or the
    /// microphone. Its own, stricter policy class (`permissions`).
    Capture,
    /// The tool hands the agent pictures of the user's own videos, which go on
    /// to the agent's AI provider. Asked for, but can be allowed for good.
    Share,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDef {
    pub name: String,
    pub title: String,
    pub description: String,
    /// Filled from the manifest file's `domain`.
    #[serde(default)]
    pub domain: String,
    pub executor: Executor,
    pub risk: Risk,
    #[serde(default)]
    pub confirm: Confirm,
    pub timeout_ms: u64,
    #[serde(default)]
    pub long_running: bool,
    pub input_schema: Value,
}

impl ToolDef {
    /// The entry of this tool in an MCP `tools/list` result.
    pub fn mcp_entry(&self) -> Value {
        json!({
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.risk == Risk::Read,
                "destructiveHint": self.risk == Risk::Destructive,
                "idempotentHint": false,
                "openWorldHint": false
            }
        })
    }

    pub fn timeout(&self) -> Duration {
        Duration::from_millis(self.timeout_ms.clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ManifestFile {
    schema_version: u32,
    domain: String,
    tools: Vec<ToolDef>,
}

pub(super) fn is_valid_tool_name(name: &str) -> bool {
    name.starts_with("backstage_")
        && name.len() <= 64
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

pub(super) fn parse_manifest(source: &str) -> Result<Vec<ToolDef>, String> {
    let file: ManifestFile = serde_json::from_str(source).map_err(|e| e.to_string())?;
    let ManifestFile {
        schema_version,
        domain,
        tools,
    } = file;
    if schema_version == 0 || schema_version > MANIFEST_SCHEMA_VERSION {
        return Err(format!(
            "manifest \"{domain}\" has schemaVersion {schema_version}, this build reads up to {MANIFEST_SCHEMA_VERSION}"
        ));
    }
    let mut out = Vec::with_capacity(tools.len());
    for mut tool in tools {
        if !is_valid_tool_name(&tool.name) {
            return Err(format!("manifest \"{domain}\": bad tool name \"{}\"", tool.name));
        }
        if !tool.input_schema.is_object() {
            return Err(format!(
                "manifest \"{domain}\": inputSchema of \"{}\" is not an object",
                tool.name
            ));
        }
        tool.domain = domain.clone();
        out.push(tool);
    }
    Ok(out)
}

/// Every declared tool, whether or not its domain is available right now.
/// A manifest that does not parse is left out as a whole: its tools vanish
/// instead of running with a schema nobody checked.
pub fn all_tools() -> &'static [ToolDef] {
    static REGISTRY: OnceLock<Vec<ToolDef>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        let mut all: Vec<ToolDef> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for source in MANIFESTS {
            match parse_manifest(source) {
                Ok(tools) => {
                    for tool in tools {
                        if seen.insert(tool.name.clone()) {
                            all.push(tool);
                        } else {
                            eprintln!("[tools] duplicate tool name left out: {}", tool.name);
                        }
                    }
                }
                Err(err) => eprintln!("[tools] manifest left out: {err}"),
            }
        }
        all
    })
}
