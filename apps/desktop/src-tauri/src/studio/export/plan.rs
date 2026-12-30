//! Checks the options of an export and turns them into a plan.

use super::*;

/// The checked request. Every value in it is safe to format into arguments.
#[derive(Clone)]
pub(super) struct Plan {
    pub(super) format: ExportFormat,
    pub(super) video_input: ExportVideoInput,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) fps: u32,
    pub(super) video_bitrate: u64,
    pub(super) output: PathBuf,
    pub(super) part: PathBuf,
    /// The distinct audio files; file `i` is ffmpeg input `i + 1`.
    pub(super) audio_inputs: Vec<PathBuf>,
    /// The audio filter graph, ending in the pad `[aout]`. None: no sound,
    /// or too many pieces for one graph.
    pub(super) audio_graph: Option<String>,
    /// Sound that is mixed into a work file before the video is made.
    pub(super) long_sound: Option<LongSound>,
    /// That work file, once it is ready.
    pub(super) mixed_sound: Option<PathBuf>,
}

pub(super) fn whole_number(value: f64, min: u32, max: u32, what: &str) -> StudioResult<u32> {
    let rounded = value.round();
    let valid = value.is_finite()
        && (value - rounded).abs() < 1e-6
        && rounded >= min as f64
        && rounded <= max as f64;
    if !valid {
        return Err(StudioError::new(format!("The export {what} is not valid.")));
    }
    Ok(rounded as u32)
}

/// Folders an export may not write into, in resolved form: the folder the
/// app is installed in and the app's own data folder (recordings, the
/// managed ffmpeg, databases, settings).
pub(super) fn forbidden_output_dirs(app: &AppHandle) -> Vec<(PathBuf, &'static str)> {
    const INSTALL: &str = "the folder Backstage is installed in";
    const DATA: &str = "Backstage's own data folder";
    let mut dirs: Vec<(PathBuf, &'static str)> = Vec::new();
    let mut add = |dir: &Path, what: &'static str| {
        if let Ok(resolved) = std::fs::canonicalize(dir) {
            // A drive or file system root is never taken as a rule.
            if resolved.parent().is_some() {
                dirs.push((resolved, what));
            }
        }
    };
    if let Ok(exe) = std::env::current_exe() {
        let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
        if let Some(folder) = exe.parent() {
            add(folder, INSTALL);
        }
        // macOS: the program is in Backstage.app/Contents/MacOS. The whole
        // bundle is the install folder.
        for ancestor in exe.ancestors() {
            let is_bundle = ancestor
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("app"))
                .unwrap_or(false);
            if is_bundle {
                add(ancestor, INSTALL);
                break;
            }
        }
    }
    if let Ok(resources) = app.path().resource_dir() {
        add(resources.as_path(), INSTALL);
    }
    if let Ok(data) = app_data_dir(app) {
        add(data.as_path(), DATA);
    }
    dirs
}

/// Checks the output path the user picked in the save dialog and returns it
/// with the path of its partial file.
///
/// Rust cannot prove that a path came from a dialog, so the path is held to
/// rules that make it harmless whatever sent it: absolute, no `..`, an
/// existing parent folder, a file name whose extension is the one of the
/// export format (so no program, script or settings file can be replaced),
/// not a folder or a link target, and not inside the install folder or the
/// app's own data folder.
pub(super) fn check_output_path(app: &AppHandle, text: &str, format: ExportFormat) -> StudioResult<(PathBuf, PathBuf)> {
    let invalid = || StudioError::new("The place to save the export is not a valid file path.");
    if text.is_empty() || text.len() > 4096 || text.contains('\0') {
        return Err(invalid());
    }
    let path = PathBuf::from(text);
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(invalid());
    }
    let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(invalid)?;
    if name.chars().any(|c| c.is_control()) || name.ends_with('.') || name.ends_with(' ') {
        return Err(invalid());
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if extension != format.extension() {
        return Err(StudioError::new(format!(
            "The file name of the export must end in .{}",
            format.extension()
        )));
    }
    let parent = path.parent().ok_or_else(invalid)?;
    let resolved_parent = std::fs::canonicalize(parent)
        .map_err(|_| StudioError::new("The folder to save the export in does not exist."))?;
    if !resolved_parent.is_dir() {
        return Err(StudioError::new("The folder to save the export in does not exist."));
    }
    for (forbidden, what) in forbidden_output_dirs(app) {
        if resolved_parent.starts_with(&forbidden) {
            return Err(StudioError::new(format!(
                "An export cannot be saved inside {what}. Pick another folder."
            )));
        }
    }
    if !picked_in_save_dialog(app, text, format) {
        return Err(StudioError::new("Choose where to save the export in the save dialog."));
    }
    crate::protected_paths::refuse_denied_path(app, &path, "Backstage does not save exports in that folder.")?;
    let part = parent.join(format!("{name}.part"));
    // What is replaced must be a plain file: never a folder, never a link.
    for existing in [&path, &part] {
        if let Ok(meta) = std::fs::symlink_metadata(existing) {
            if !meta.file_type().is_file() {
                return Err(StudioError::new(format!(
                    "\"{}\" exists and is not a plain file, so the export cannot replace it.",
                    existing.display()
                )));
            }
        }
    }
    Ok((path, part))
}

/// Whether the user picked `text` in the save dialog this run. The dialog
/// adds the exact file it returns to the fs plugin's runtime scope, which
/// starts empty. The page appends the format's extension when the user typed
/// a name without it (`withExtension`), so the name without that extension
/// counts too.
pub(super) fn picked_in_save_dialog(app: &AppHandle, text: &str, format: ExportFormat) -> bool {
    use tauri_plugin_fs::FsExt;
    let Some(scope) = app.try_fs_scope() else {
        return false;
    };
    save_dialog_names(text, format)
        .into_iter()
        .any(|candidate| scope.is_allowed(Path::new(candidate)))
}

/// The paths the save dialog may have returned for the output `text`: the
/// text itself, and the text without the format's extension.
pub(super) fn save_dialog_names(text: &str, format: ExportFormat) -> Vec<&str> {
    let suffix = format!(".{}", format.extension());
    let typed = text
        .len()
        .checked_sub(suffix.len())
        .filter(|cut| *cut > 0 && text.is_char_boundary(*cut) && text[*cut..].eq_ignore_ascii_case(&suffix))
        .map(|cut| &text[..cut]);
    std::iter::once(text).chain(typed).collect()
}

pub(super) fn check_piece_count(count: usize) -> StudioResult<()> {
    if count > MAX_AUDIO_SEGMENTS {
        return Err(StudioError::new(format!(
            "The export has more than {MAX_AUDIO_SEGMENTS} pieces of sound, which is more than it can mix."
        )));
    }
    Ok(())
}

/// Checks the audio edit list and says how it is mixed. None: no sound.
pub(super) fn plan_audio(
    app: &AppHandle,
    segments: &[AudioEditSegment],
    duration_ms: f64,
) -> StudioResult<Option<PlannedSound>> {
    check_piece_count(segments.len())?;
    if segments.is_empty() {
        return Ok(None);
    }
    let root = std::fs::canonicalize(recordings_root(app)?)
        .map_err(|e| StudioError::new(format!("Cannot find the recordings folder: {e}")))?;
    let mut inputs: Vec<PathBuf> = Vec::new();
    let mut resolved_inputs: HashMap<PathBuf, usize> = HashMap::new();
    // Thousands of pieces come from a few files; each file is checked once.
    let mut checked: HashMap<&str, usize> = HashMap::new();
    let mut pieces: Vec<AudioPiece> = Vec::new();
    for segment in segments {
        let numbers = [
            segment.media_start_ms,
            segment.media_end_ms,
            segment.output_start_ms,
            segment.speed,
            segment.gain,
            segment.fade_in_ms,
            segment.fade_out_ms,
        ];
        let in_range = numbers.iter().all(|value| value.is_finite())
            && segment.speed >= MIN_SPEED
            && segment.speed <= MAX_SPEED
            && segment.gain >= 0.0
            && segment.gain <= MAX_GAIN
            && segment.media_start_ms >= -1.0
            && segment.media_end_ms <= MAX_MEDIA_MS
            && segment.output_start_ms >= -1.0
            && segment.output_start_ms <= MAX_MEDIA_MS
            && segment.fade_in_ms >= 0.0
            && segment.fade_in_ms <= MAX_MEDIA_MS
            && segment.fade_out_ms >= 0.0
            && segment.fade_out_ms <= MAX_MEDIA_MS;
        if !in_range {
            return Err(StudioError::new(
                "A piece of sound in the export has a time, speed or volume that is not valid.",
            ));
        }
        let start_ms = segment.media_start_ms.max(0.0);
        let end_ms = segment.media_end_ms;
        let output_ms = segment.output_start_ms.max(0.0);
        // Silent, empty, or past the end of the export: nothing to mix.
        if segment.gain <= 0.0 || end_ms - start_ms < 1.0 || output_ms >= duration_ms {
            continue;
        }
        // Sound comes only from project files: an absolute path to an
        // existing file whose resolved location is inside the recordings folder.
        let input = match checked.get(segment.path.as_str()) {
            Some(index) => *index,
            None => {
                let file = require_readable_file(app, &segment.path)?;
                let resolved = std::fs::canonicalize(&file)
                    .map_err(|_| StudioError::new(format!("The file \"{}\" does not exist.", segment.path)))?;
                if !resolved.starts_with(&root) {
                    return Err(StudioError::new(format!(
                        "The sound file \"{}\" is not inside the recordings folder.",
                        segment.path
                    )));
                }
                let index = *resolved_inputs.entry(resolved).or_insert_with(|| {
                    inputs.push(file);
                    inputs.len() - 1
                });
                checked.insert(segment.path.as_str(), index);
                index
            }
        };
        pieces.push(AudioPiece {
            input,
            start_s: start_ms / 1000.0,
            end_s: end_ms / 1000.0,
            delay_samples: (output_ms * MIX_SAMPLE_RATE as f64 / 1000.0).round() as u64,
            speed: segment.speed,
            gain: segment.gain,
            fade_in_s: segment.fade_in_ms / 1000.0,
            fade_out_s: segment.fade_out_ms / 1000.0,
        });
    }
    if pieces.is_empty() {
        return Ok(None);
    }
    Ok(Some(arrange_sound(inputs, pieces, duration_ms)))
}

pub(super) fn plan_export(app: &AppHandle, options: &ExportOptions) -> StudioResult<Plan> {
    let width = whole_number(options.width, 16, MAX_SIDE, "width")?;
    let height = whole_number(options.height, 16, MAX_SIDE, "height")?;
    let fps = whole_number(options.fps, 1, 120, "frame rate")?;
    let duration_ok = options.duration_ms.is_finite()
        && options.duration_ms > 0.0
        && options.duration_ms <= MAX_MEDIA_MS;
    if !duration_ok {
        return Err(StudioError::new("The export length is not valid."));
    }
    if !options.video_bitrate.is_finite() {
        return Err(StudioError::new("The export bitrate is not valid."));
    }
    let video_bitrate = options.video_bitrate.round().clamp(MIN_BITRATE, MAX_BITRATE) as u64;
    let (output, part) = check_output_path(app, &options.output_path, options.format)?;
    // A GIF has no sound.
    let sound = if options.format == ExportFormat::Gif {
        None
    } else {
        plan_audio(app, &options.audio, options.duration_ms)?
    };
    let (audio_inputs, audio_graph, long_sound) = match sound {
        None => (Vec::new(), None, None),
        Some(PlannedSound::Graph(inputs, graph)) => (inputs, Some(graph), None),
        Some(PlannedSound::Long(long)) => (Vec::new(), None, Some(long)),
    };
    Ok(Plan {
        format: options.format,
        video_input: options.video_input,
        width,
        height,
        fps,
        video_bitrate,
        output,
        part,
        audio_inputs,
        audio_graph,
        long_sound,
        mixed_sound: None,
    })
}
