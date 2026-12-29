// Post-merge validator. A merge of two valid edits can be invalid: two peers
// split the same clip at different points, one trims a clip into a piece the
// other kept, both delete "the last but one" clip. Every peer runs the same
// pure function on the same merged document, so they all reach the same
// result and write the same fixes (identical values, so concurrent fixes
// cannot fight).
//
// The rules are the editor's own (`normalizeClips`, `normalizeZooms` and the
// defaults of `migrateStudioProject`); ties are broken by id so the result
// never depends on the order the merge happened to produce.

import type { LoroDoc } from "loro-crdt";
import { applyEditDiff, docToEdit, readDocMeta } from "@/collab/schema";
import { withSharedPaths } from "@/collab/shared-paths";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { deepEqual } from "@/studio/lib/history";
import { clamp } from "@/studio/lib/math";
import { normalizeClips } from "@/studio/lib/timeline";
import { normalizeZooms } from "@/studio/lib/zoom";
import {
  type Clip,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
  DEFAULT_ZOOM_SCALE,
  DEFAULT_ZOOM_SETTINGS,
  type VideoEdit,
  type ZoomFocus,
  type ZoomSegment,
} from "@/studio/types";

/** Commit origin of validator fixes. Undo ignores them. */
export const NORMALIZE_ORIGIN = "collab:normalize";

/**
 * Id of the clip put back when a merge leaves no clip at all. Fixed, so every
 * peer restores the same clip instead of each adding its own.
 */
export const RESTORED_CLIP_ID = "restored-full-source";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const byId = (a: { id: string }, b: { id: string }): number => {
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
};

const normalizeClipList = (
  clips: readonly Clip[],
  sourceDurationMs: number
): Clip[] => {
  // A clip without a usable range is an orphan (a half-merged or damaged
  // entry): drop it rather than guess.
  const usable = clips.filter(
    (clip) =>
      typeof clip.id === "string" &&
      isFiniteNumber(clip.sourceStart) &&
      isFiniteNumber(clip.sourceEnd)
  );
  // Same start: id decides, so the earlier clip that wins the overlap is the
  // same on every peer. `normalizeClips` sorts stably and keeps that order.
  const sorted = [...usable].sort(
    (a, b) => a.sourceStart - b.sourceStart || byId(a, b)
  );
  const result = normalizeClips(sorted, sourceDurationMs);
  if (result.length > 0) {
    return result;
  }
  // Every clip was deleted or squeezed out: keep the whole recording, like a
  // new project (`createDefaultEdit`).
  return [
    {
      id: RESTORED_CLIP_ID,
      sourceStart: 0,
      sourceEnd: Math.max(0, sourceDurationMs),
      speed: 1,
    },
  ];
};

const normalizeFocus = (focus: unknown): ZoomFocus => {
  const value = focus as Partial<{ mode: string; x: unknown; y: unknown }>;
  if (
    value?.mode === "fixed" &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y)
  ) {
    return { mode: "fixed", x: clamp(value.x, 0, 1), y: clamp(value.y, 0, 1) };
  }
  return { mode: "cursor" };
};

const normalizeEase = (value: number | undefined): number | undefined =>
  isFiniteNumber(value) && value >= 0 ? value : undefined;

const normalizeZoomList = (
  zooms: readonly ZoomSegment[],
  sourceDurationMs: number
): ZoomSegment[] => {
  const usable = zooms
    .filter(
      (zoom) =>
        typeof zoom.id === "string" &&
        isFiniteNumber(zoom.start) &&
        isFiniteNumber(zoom.end)
    )
    .map(({ easeInMs, easeOutMs, ...zoom }) => {
      const fixed: ZoomSegment = {
        ...zoom,
        scale: isFiniteNumber(zoom.scale) ? zoom.scale : DEFAULT_ZOOM_SCALE,
        focus: normalizeFocus(zoom.focus),
        origin: zoom.origin === "auto" ? "auto" : "manual",
      };
      // Optional fields stay absent rather than become `undefined`.
      const easeIn = normalizeEase(easeInMs);
      const easeOut = normalizeEase(easeOutMs);
      return {
        ...fixed,
        ...(easeIn === undefined ? {} : { easeInMs: easeIn }),
        ...(easeOut === undefined ? {} : { easeOutMs: easeOut }),
      };
    })
    .sort((a, b) => a.start - b.start || byId(a, b));
  return normalizeZooms(usable, sourceDurationMs);
};

/**
 * Settings of the right kind: a missing value, one of another type or a
 * number that is not finite gets its default. Another peer wrote them.
 */
const settingsLike = <T extends object>(
  defaults: T,
  value: Partial<T> | undefined
): T => {
  const result = { ...defaults, ...value };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    const own = result[key];
    if (
      typeof own !== typeof defaults[key] ||
      own === null ||
      (typeof own === "number" && !Number.isFinite(own))
    ) {
      result[key] = defaults[key];
    }
  }
  return result;
};

/**
 * Makes a merged edit valid again. Deterministic and idempotent:
 * - Clips: sorted by source time, inside the recording, speed in range, no
 *   overlap (the earlier clip keeps its range, the later one gives way), none
 *   shorter than `MIN_CLIP_SOURCE_MS`, and never none at all.
 * - Zooms: sorted, inside the recording, scale in range, no overlap (the
 *   earlier wins), none shorter than `MIN_ZOOM_SEGMENT_MS`, a valid focus.
 *   Zooms over a cut stay (they are in source time and come back when the
 *   cut is undone), as in the single-user editor.
 * - Entries without a usable range are dropped (orphans).
 * - Missing or unusable settings get their defaults, as when a project file
 *   is read.
 * - Files are named inside the project folder only (`shared-paths.ts`).
 * - Caption settings keep the editor's limits (`sanitizeCaptionSettings`).
 */
export const normalizeEdit = (
  edit: VideoEdit,
  sourceDurationMs: number
): VideoEdit => {
  const partial = edit as Partial<VideoEdit>;
  return withSharedPaths({
    ...edit,
    frame: settingsLike(DEFAULT_FRAME_STYLE, partial.frame),
    zoom: settingsLike(DEFAULT_ZOOM_SETTINGS, partial.zoom),
    cursor: settingsLike(DEFAULT_CURSOR_SETTINGS, partial.cursor),
    camera: settingsLike(DEFAULT_CAMERA_SETTINGS, partial.camera),
    audio: settingsLike(DEFAULT_AUDIO_SETTINGS, partial.audio),
    // A document written before captions existed reads the defaults.
    captions: sanitizeCaptionSettings(partial.captions),
    clips: normalizeClipList(partial.clips ?? [], sourceDurationMs),
    zooms: normalizeZoomList(partial.zooms ?? [], sourceDurationMs),
  });
};

/**
 * Reads the document, validates it and, only when something had to be
 * fixed, writes the fixes back as one commit with `NORMALIZE_ORIGIN`.
 * Returns the valid edit and whether a fix was written. With `readOnly` the
 * fixes stay in the returned edit: a viewer writes nothing, an editor's app
 * makes the same fix.
 */
export const normalizeDoc = (
  doc: LoroDoc,
  readOnly = false
): { edit: VideoEdit; fixed: boolean } => {
  const raw = docToEdit(doc);
  const { sourceDurationMs } = readDocMeta(doc);
  const edit = normalizeEdit(raw, sourceDurationMs);
  if (readOnly || deepEqual(raw, edit)) {
    return { edit, fixed: false };
  }
  applyEditDiff(doc, raw, edit);
  doc.commit({ origin: NORMALIZE_ORIGIN });
  return { edit, fixed: true };
};
