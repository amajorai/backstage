//! Puts the files of a restore in place: all of them or none. A file that is
//! replaced is moved aside first, into the folder the new ones waited in, so
//! this needs no room on the disk. When one cannot be replaced, all go back.
//!
//! A plan of it is saved before the first file moves and deleted after the
//! last. So a plan that is still there belongs to a restore that stopped in
//! the middle, for example because the computer went down. The next start
//! takes that one back (`undo_unfinished`).

use std::collections::BTreeSet;
use std::fs::{File, TryLockError};
use std::io::{Error, ErrorKind, Read, Result as IoResult, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use cap_std::fs::Dir;
use serde::{Deserialize, Serialize};

use super::restore::{reject_destination_links, Place, STAGE_PREFIX};
use super::{Folders, GALLERY};

const PLAN: &str = "plan.json";
/// They belong to the database that is replaced, so they go with it.
const GALLERY_LOGS: &[&str] = &["gallery.db-wal", "gallery.db-shm"];
/// Windows can hold on to a file for a moment after it was closed.
const TRIES: u32 = 10;
const WAIT: Duration = Duration::from_millis(100);

#[derive(Serialize, Deserialize)]
struct Plan {
    /// The name of the folder the gallery waits in, when that is not the one
    /// with this plan.
    gallery_stage: Option<String>,
    files: Vec<Item>,
    /// The folders the restore makes, each before the ones in it.
    folders: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Item {
    /// The name in the backup, which is also the path in the app folder.
    name: String,
    /// The name of the new file while it waits.
    staged: String,
    /// Whether there was a file of this name before the restore.
    replaces: bool,
}

fn retry<T>(tries: u32, mut work: impl FnMut() -> IoResult<T>) -> IoResult<T> {
    let mut result = work();
    for _ in 1..tries {
        if result.is_ok() {
            break;
        }
        std::thread::sleep(WAIT);
        result = work();
    }
    result
}

fn exists(path: &Path) -> IoResult<bool> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

fn remove_if_there(path: &Path) -> IoResult<()> {
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Whether a folder of an earlier restore still holds files of the user.
pub(super) fn is_unfinished(stage: &Path) -> bool {
    stage.join(PLAN).exists()
}

/// What the user is told while such a folder is there.
pub(super) fn unfinished(stage: &Path) -> String {
    format!(
        "An earlier restore did not finish, and not all your files are back in their place. They are kept in {}. Quit Backstage and open it again to put them back.",
        stage.display()
    )
}

impl Plan {
    fn new(files: Vec<(String, String)>, folders: &Folders, gallery_stage: Option<String>) -> IoResult<Self> {
        let mut parents = BTreeSet::new();
        for (name, _) in &files {
            parents.extend(name.match_indices('/').map(move |(end, _)| &name[..end]));
        }
        let mut made = Vec::new();
        for parent in parents {
            if !exists(&folders.data.join(parent))? {
                made.push(parent.to_string());
            }
        }
        let files = files
            .into_iter()
            .map(|(name, staged)| {
                let replaces = exists(&folders.of(&name).join(&name))?;
                Ok(Item { name, staged, replaces })
            })
            .collect::<IoResult<_>>()?;
        Ok(Self { gallery_stage, files, folders: made })
    }

    /// Saves the plan whole or not at all. While the returned file is open,
    /// another copy of the app sees that the restore is still at work.
    fn save(&self, stage: &Path) -> IoResult<File> {
        let (temporary, path) = (stage.join("plan.tmp"), stage.join(PLAN));
        let mut file = File::create(&temporary)?;
        file.write_all(&serde_json::to_vec(self)?)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temporary, &path)?;
        let held = File::open(&path)?;
        // Some network drives have no locks. The restore works without.
        let _ = held.lock();
        Ok(held)
    }

    fn put_in_place(
        &self,
        folders: &Folders,
        stages: &Folders,
        mut progress: impl FnMut(usize, &str),
    ) -> Result<(), String> {
        let open = |folder: &Path| {
            Dir::open_ambient_dir(folder, cap_std::ambient_authority()).map_err(|e| format!("{e}."))
        };
        let data = (open(&folders.data)?, open(&stages.data)?);
        let gallery = (open(&folders.gallery)?, open(&stages.gallery)?);
        for (index, item) in self.files.iter().enumerate() {
            reject_destination_links(folders.of(&item.name), Path::new(&item.name))?;
            let (root, stage) = if item.name == GALLERY { &gallery } else { &data };
            item.put_in_place(root, stage).map_err(|e| format!("\"{}\" could not be replaced: {e}.", item.name))?;
            progress(self.files.len() - index - 1, &item.name);
        }
        Ok(())
    }

    /// Takes back all that was done and returns how many files could not be.
    fn undo(&self, folders: &Folders, stages: &Folders) -> usize {
        let mut stuck = 0;
        for item in self.files.iter().rev() {
            // One that stays stuck is worth a wait, thousands are not.
            let tries = if stuck == 0 { TRIES } else { 1 };
            if let Err(error) = retry(tries, || item.undo(folders, stages)) {
                eprintln!("[backup] \"{}\" could not be put back: {error}", item.name);
                stuck += 1;
            }
        }
        for folder in self.folders.iter().rev() {
            // Fails when something else is in it by now: then it stays.
            let _ = std::fs::remove_dir(folders.data.join(folder));
        }
        stuck
    }
}

/// Moves a file of the user to `saved` in the folder `stage`. False when
/// there is no such file.
fn set_aside(folder: &Dir, name: &Path, stage: &Dir, saved: &str) -> IoResult<bool> {
    match folder.symlink_metadata(name) {
        Ok(meta) if meta.is_dir() => Err(Error::other("a folder has this name")),
        Ok(_) => retry(TRIES, || folder.rename(name, stage, saved)).map(|()| true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

impl Item {
    /// The name of the replaced file while it is kept.
    fn saved(&self) -> String {
        format!("{}.old", self.staged)
    }

    fn put_in_place(&self, root: &Dir, stage: &Dir) -> IoResult<()> {
        let relative = Path::new(&self.name);
        let folder = match relative.parent().filter(|parent| !parent.as_os_str().is_empty()) {
            Some(parent) => {
                root.create_dir_all(parent)?;
                root.open_dir(parent)?
            }
            None => root.try_clone()?,
        };
        let file_name = Path::new(relative.file_name().ok_or(ErrorKind::InvalidFilename)?);
        if self.name == GALLERY {
            for log in GALLERY_LOGS {
                set_aside(root, Path::new(log), stage, log)?;
            }
        }
        if !set_aside(&folder, file_name, stage, &self.saved())? && self.replaces {
            return Err(Error::other("it was moved or deleted during the restore"));
        }
        retry(TRIES, || stage.rename(&self.staged, &folder, file_name))
    }

    /// Undoes `put_in_place`, however far that came. It can stop anywhere and
    /// run again: a file that is back, or was never replaced, is left alone.
    fn undo(&self, folders: &Folders, stages: &Folders) -> IoResult<()> {
        let (folder, stage) = (folders.of(&self.name), stages.of(&self.name));
        let (target, staged, saved) = (folder.join(&self.name), stage.join(&self.staged), stage.join(self.saved()));
        let was_replaced = exists(&saved)?;
        let was_added = !was_replaced && !self.replaces && !exists(&staged)? && exists(&target)?;
        if self.name == GALLERY && (was_replaced || was_added) {
            // The own ones were moved aside, so these are of the other one.
            for log in GALLERY_LOGS {
                remove_if_there(&folder.join(log))?;
            }
        }
        if was_replaced {
            std::fs::rename(&saved, &target)?;
        } else if was_added {
            std::fs::rename(&target, &staged)?;
        }
        if self.name == GALLERY {
            for log in GALLERY_LOGS {
                if exists(&stage.join(log))? {
                    std::fs::rename(stage.join(log), folder.join(log))?;
                }
            }
        }
        Ok(())
    }
}

/// Ends a restore that is done or taken back: without its plan the folder is
/// only waste. The plan goes first, as nothing else tells what is in there.
fn delete_plan(stages: &Folders) -> IoResult<()> {
    retry(TRIES, || remove_if_there(&stages.data.join(PLAN)))
}

/// What cannot be deleted now is deleted by the next restore or wipe.
fn delete_stages(stages: &Folders) {
    let _ = retry(TRIES, || std::fs::remove_dir_all(&stages.data));
    if stages.gallery != stages.data {
        let _ = retry(TRIES, || std::fs::remove_dir_all(&stages.gallery));
    }
}

/// Moves the checked files into the app folders. `files` has the name of each
/// in the backup and in its stage. `progress` gets how many are left and the
/// one that is done. The last place is the one of the gallery.
pub(super) fn replace(
    places: Vec<Place>,
    folders: &Folders,
    files: Vec<(String, String)>,
    progress: impl FnMut(usize, &str),
) -> Result<(), String> {
    let gallery_stage = match places.as_slice() {
        [_, gallery] => gallery.stage.path().file_name().map(|name| name.to_string_lossy().into_owned()),
        _ => None,
    };
    let failed = |error: Error| format!("The restore could not start: {error}. Nothing was changed.");
    let plan = Plan::new(files, folders, gallery_stage).map_err(failed)?;
    let held = plan.save(places[0].stage.path()).map_err(failed)?;
    // From here on they hold the user's own files, so they are no longer
    // deleted by themselves, not even after a panic.
    let kept: Vec<PathBuf> = places.into_iter().map(|place| place.stage.keep()).collect();
    let stages = Folders { data: kept[0].clone(), gallery: kept[kept.len() - 1].clone() };

    let done = plan
        .put_in_place(folders, &stages, progress)
        .and_then(|()| delete_plan(&stages).map_err(|e| format!("The restore could not be finished: {e}.")));
    let Err(error) = done else {
        drop(held);
        delete_stages(&stages);
        return Ok(());
    };
    if plan.undo(folders, &stages) > 0 {
        let mut places = stages.data.display().to_string();
        if stages.gallery != stages.data {
            places.push_str(&format!(" and {}", stages.gallery.display()));
        }
        return Err(format!(
            "{error} Not everything could be put back, so some files are now the ones of the backup. Your own are kept in {places}. Quit Backstage and open it again to put them back."
        ));
    }
    drop(held);
    if delete_plan(&stages).is_ok() {
        delete_stages(&stages);
    }
    Err(format!("{error} Nothing was changed."))
}

/// Takes back a restore that stopped in the middle. Nothing may have the
/// files open yet.
pub(super) fn undo_unfinished(folders: &Folders) -> Result<(), String> {
    let Ok(entries) = std::fs::read_dir(&folders.data) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let stage = entry.path();
        if !entry.file_name().to_string_lossy().starts_with(STAGE_PREFIX) || !is_unfinished(&stage) {
            continue;
        }
        let failed = |error: Error| format!("{} ({error})", unfinished(&stage));
        let mut file = File::open(stage.join(PLAN)).map_err(failed)?;
        if matches!(file.try_lock(), Err(TryLockError::WouldBlock)) {
            return Err("Another copy of Backstage is restoring a backup. Wait until it is done.".into());
        }
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).map_err(failed)?;
        let plan: Plan = serde_json::from_slice(&bytes).map_err(|error| failed(error.into()))?;
        let gallery = plan.gallery_stage.as_ref().map_or_else(|| stage.clone(), |name| folders.gallery.join(name));
        let stages = Folders { data: stage.clone(), gallery };
        if plan.undo(folders, &stages) > 0 {
            return Err(unfinished(&stage));
        }
        drop(file);
        delete_plan(&stages).map_err(failed)?;
        delete_stages(&stages);
    }
    Ok(())
}
