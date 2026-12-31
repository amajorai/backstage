//! Puts a backup back. All of it is unpacked and checked in a folder beside
//! the data before the first file is replaced; then the files are renamed
//! into place, not copied (`replace`). So a restore needs room for the
//! unpacked backup once, next to the data it replaces. The settings go last.
//!
//! Some things are of this computer and stay: its coding agents, what agents
//! may do, and its license.

use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};
use tempfile::TempDir;

use super::{archive, copy, is_left_behind, replace, safe_name, space, CopyError, Folders};
use super::{COPY_BUFFER, GALLERY, LICENSE, MANIFEST, SETTINGS};

pub(super) const STAGE_PREFIX: &str = ".backstage-restore-";
/// Room on top of the files: a small file takes a whole block on the disk.
const SPARE: u64 = 64 * 1024 * 1024;
const BLOCK: u64 = 4096;

pub(super) fn reject_destination_links(root: &Path, relative: &Path) -> Result<(), String> {
    let mut current = root.to_path_buf();
    for component in relative.components() {
        current.push(component.as_os_str());
        match std::fs::symlink_metadata(&current) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err(format!(
                    "\"{}\" in the app folder is a link, so nothing can be restored there. Replace it with a real folder and try again.",
                    component.as_os_str().to_string_lossy()
                ))
            }
            Ok(_) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}

/// Removes what a restore left when the computer went down in the middle of
/// it. That can be as large as the whole library. One that still holds files
/// of the user is not removed and stops what comes next.
fn remove_old_stages(folder: &Path) -> Result<(), String> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if is_folder && entry.file_name().to_string_lossy().starts_with(STAGE_PREFIX) {
            if replace::is_unfinished(&entry.path()) {
                return Err(replace::unfinished(&entry.path()));
            }
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
    Ok(())
}

/// A folder files go to, with the folder they wait in until all are checked.
/// Both are on one disk, so a file moves in one step. A wipe uses it the
/// other way round.
pub(super) struct Place {
    pub folder: PathBuf,
    pub stage: TempDir,
}

impl Place {
    pub fn new(folder: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        remove_old_stages(folder)?;
        let stage = tempfile::Builder::new()
            .prefix(STAGE_PREFIX)
            .tempdir_in(folder)
            .map_err(|e| space::write_error(folder, &e))?;
        Ok(Self { folder: folder.to_path_buf(), stage })
    }
}

/// The coding agents of a computer in its settings, and which of them the
/// chat panel uses. `AI` holds which one writes text (`routing.text`).
const AGENTS: &str = "acp_agents";
const CHAT_AGENT: &str = "acp_text_gen_agent_id";
const AI: &str = "ai_settings";

/// Whether agents may connect (`http_bridge`) and what they may do without a
/// question (`tools::permissions`). Without a value both are at the safe
/// default.
const AGENT_RULES: [&str; 2] = ["mcp_bridge_enabled", "agent_tool_policy"];

/// What this computer has now in its settings or license file. A file that is
/// missing or damaged has nothing to keep. One that is there but cannot be
/// read stops the restore, which would delete what is in it.
fn current(folder: &Path, name: &str) -> Result<Map<String, Value>, String> {
    match std::fs::read(folder.join(name)) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_default()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("The current \"{name}\" could not be read: {error}")),
    }
}

/// Whether this computer has a license. The page keeps the key with the
/// activation of this computer, and deletes both once the license server
/// refuses them (`loadStoredLicense` in `use-license-store.ts`). So when both
/// are there, they are the ones that work, and those of a backup may not.
fn has_license(folder: &Path) -> Result<bool, String> {
    let license = current(folder, LICENSE)?;
    let is_set = |key: &str| license.get(key).and_then(Value::as_str).is_some_and(|text| !text.is_empty());
    Ok(is_set("license_key") && is_set("activation_id"))
}

/// Whether the page uses the routing in these AI settings. It replaces older
/// ones, and then the agent of the chat panel writes the text too
/// (`migrateAiSettings` in `ai-providers/settings.ts`).
fn has_routing(ai: &Value) -> bool {
    ai.get("schemaVersion").and_then(Value::as_f64).is_some_and(|version| version != 0.0)
}

/// The settings of a backup with the coding agents of this computer and its
/// rules for agents. An agent is a program to run, and a backup from somebody
/// else could name any. So none comes from the backup, and neither does the
/// choice of one: its id could be that of an agent here.
fn with_own_agents(backup: &[u8], own: &Map<String, Value>) -> Result<Vec<u8>, String> {
    let mut settings: Value = serde_json::from_slice(backup).map_err(|_| "Backup settings are corrupt")?;
    let object = settings.as_object_mut().ok_or("Backup settings must be an object")?;

    let agents = own.get(AGENTS).and_then(Value::as_array).cloned().unwrap_or_default();
    let is_own = |id: &&Value| id.is_string() && agents.iter().any(|agent| agent.get("id") == Some(*id));
    let chat_agent = own.get(CHAT_AGENT).filter(is_own);
    let own_ai = own.get(AI).filter(|ai| has_routing(ai));
    let own_text = own_ai.and_then(|ai| ai.pointer("/routing/text"));
    let text_agent = match own_ai {
        Some(_) => own_text.filter(|text| text["kind"] == "agent").and_then(|text| text.get("agentId")),
        None => chat_agent,
    }
    .filter(is_own);

    if let Some(ai) = object.get_mut(AI).filter(|ai| has_routing(ai)).and_then(Value::as_object_mut) {
        let mut routing = match ai.remove("routing") {
            Some(Value::Object(routing)) => routing,
            _ => Map::new(),
        };
        let is_provider = |text: &Value| text["kind"] == "provider";
        let text = match text_agent {
            Some(id) => Some(json!({ "kind": "agent", "agentId": id })),
            None => routing.remove("text").filter(is_provider).or_else(|| own_text.cloned().filter(is_provider)),
        };
        // Without a route the page takes its default provider.
        routing.remove("text");
        if let Some(text) = text {
            routing.insert("text".into(), text);
        }
        ai.insert("routing".into(), Value::Object(routing));
    } else {
        // The backup is from before there was a routing.
        object.remove(AI);
        if let Some(ai) = own_ai {
            object.insert(AI.into(), ai.clone());
        }
    }
    object.insert(CHAT_AGENT.into(), chat_agent.cloned().unwrap_or_default());
    object.insert(AGENTS.into(), Value::Array(agents));
    for key in AGENT_RULES {
        match own.get(key) {
            Some(value) => object.insert(key.into(), value.clone()),
            None => object.remove(key),
        };
    }
    serde_json::to_vec(&settings).map_err(|e| e.to_string())
}

/// `progress` gets the work done, all work and the file. Unpacking counts by
/// bytes, moving a file into place as one.
pub(super) fn restore(path: &Path, folders: &Folders, mut progress: impl FnMut(u64, u64, &str)) -> Result<(), String> {
    let archive::Backup { mut archive, files: count, bytes: needed } = archive::open(path)?;
    let total = needed + count;
    // One that stopped in the middle first: its files are not all the user's.
    replace::undo_unfinished(folders)?;
    // The gallery is in a folder of its own only on Linux.
    let mut places = vec![Place::new(&folders.data)?];
    if folders.gallery != folders.data {
        places.push(Place::new(&folders.gallery)?);
    }
    let gallery_place = places.len() - 1;
    let room = needed.saturating_add(count * BLOCK).saturating_add(SPARE);
    space::require(&folders.data, room, "Restoring this backup")?;

    let mut buffer = vec![0; COPY_BUFFER];
    let mut done = 0u64;
    let mut files = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|e| format!("The backup is damaged: {e}"))?;
        let name = entry.name().map_err(|e| e.to_string())?.trim_end_matches('/').to_string();
        let relative = safe_name(&name)?;
        let place = if name == GALLERY { gallery_place } else { 0 };
        let Place { folder, stage } = &places[place];
        // An empty folder is not restored: each is made for the files in it.
        if entry.is_dir() || is_left_behind(&name) {
            continue;
        }
        reject_destination_links(folder, &relative)?;
        let temporary = index.to_string();
        let staged = stage.path().join(&temporary);
        let failed = |error: std::io::Error| space::write_error(folder, &error);
        let mut file = File::create(&staged).map_err(failed)?;
        // One byte more than declared is enough to know that it is a lie.
        let declared = entry.size();
        let actual = copy(&mut (&mut entry).take(declared.saturating_add(1)), &mut file, &mut buffer, |bytes| {
            if name != MANIFEST {
                done += bytes;
                progress(done.min(needed), total, &name);
            }
        })
        .map_err(|error| match error {
            CopyError::Read(error) => format!("\"{name}\" in the backup is damaged: {error}"),
            CopyError::Write(error) => failed(error),
        })?;
        if actual != declared {
            return Err(format!("\"{name}\" in the backup is damaged: its size is not the one it should have."));
        }
        if name == MANIFEST {
            archive::parse_manifest(&std::fs::read(&staged).map_err(|e| e.to_string())?)?;
            continue;
        }
        if name == SETTINGS {
            let backup = std::fs::read(&staged).map_err(|e| e.to_string())?;
            let settings = with_own_agents(&backup, &current(folder, SETTINGS)?)?;
            drop(file);
            std::fs::write(&staged, settings).map_err(failed)?;
            file = File::options().write(true).open(&staged).map_err(failed)?;
        }
        file.sync_all().map_err(failed)?;
        files.push((name, temporary));
    }
    if files.iter().any(|(name, _)| name == LICENSE) && has_license(&folders.data)? {
        files.retain(|(name, _)| name != LICENSE);
    }
    files.sort_by_key(|(name, _)| name == SETTINGS);
    replace::replace(places, folders, files, |left, name| progress(total - left as u64, total, name))
}
