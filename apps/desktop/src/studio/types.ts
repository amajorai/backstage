// Studio (recording + video editing) data model.
//
// Everything here is persisted to `<appData>/recordings/<id>/project.json` or
// `cursor.json`, so it follows the data versioning contract in
// `.claude/CLAUDE.md`: every file carries `schemaVersion`, is read through
// `migrateStudioProject` / `migrateCursorTrackFile`, and fields are only ever
// added (optional, with a default that keeps old behaviour).
//
// Time units: milliseconds. "Source time" is measured from the start of the
// media a clip shows (the recording, or an imported file); "output time" is
// the position in the edited video after clips (trims, cuts, speed changes)
// are applied. Zooms, cursor samples and track offsets are in the
// recording's source time so cutting a clip never shifts them.
//
// The model lives in `types/*.ts`; this module gathers it so every import of
// `@/studio/types` keeps working:
// - `types/media.ts`      recording sources, cursor telemetry, media bin assets
// - `types/timeline.ts`   main-track clips, overlay and audio tracks, items
// - `types/edit.ts`       edit settings, transcripts, the project file
// - `types/defaults.ts`   limits, defaults, fresh and blank projects
// - `types/migrations.ts` the read pipeline (v1 to v2 to v3)

// biome-ignore lint/performance/noBarrelFile: keeps the 85 existing `@/studio/types` imports working after the split; every module here is needed by the data model.
export * from "@/studio/types/defaults";
export * from "@/studio/types/edit";
export * from "@/studio/types/media";
export * from "@/studio/types/migrations";
export * from "@/studio/types/timeline";
