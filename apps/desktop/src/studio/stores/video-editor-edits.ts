// The named edits of the video editor (settings, clips, zooms). Each one is a
// recipe handed to the store's `applyEdit`, so it is one undo step and goes
// through whichever edit engine the store runs on (solo or shared).

import type { CursorSampler } from "@/studio/lib/cursor";
import { followClips } from "@/studio/lib/editing/follow-clips";
import { fitTransitions, setTransition } from "@/studio/lib/editing/main-track";
import { deepEqual } from "@/studio/lib/history";
import { clamp } from "@/studio/lib/math";
import {
  outputToSource,
  removeClip,
  setClipSpeed,
  splitAtOutput,
  trimClipEnd,
  trimClipStart,
} from "@/studio/lib/timeline";
import {
  generateAutoZooms,
  MIN_ZOOM_SEGMENT_MS,
  normalizeZooms,
  replaceAutoZooms,
} from "@/studio/lib/zoom";
import {
  NEW_ZOOM_LENGTH_MS,
  type VideoEditorState,
  type VideoEditorStore,
  type ZoomDragMode,
} from "@/studio/stores/video-editor-store";
import {
  type Clip,
  DEFAULT_ZOOM_SCALE,
  type VideoEdit,
  type ZoomSegment,
} from "@/studio/types";

export type EditorEditActions = Pick<
  VideoEditorState,
  | "updateFrame"
  | "updateCursor"
  | "updateCamera"
  | "updateAudio"
  | "updateZoomSettings"
  | "splitAtPlayhead"
  | "removeClip"
  | "trimClipStart"
  | "trimClipEnd"
  | "setClipSpeed"
  | "setClipTransition"
  | "addZoomAtPlayhead"
  | "updateZoom"
  | "setZoomRange"
  | "removeZoom"
  | "regenerateAutoZooms"
>;

export interface EditorEditContext {
  applyEdit: VideoEditorState["applyEdit"];
  get: () => VideoEditorState;
  set: VideoEditorStore["setState"];
  sampler: CursorSampler;
  sourceDurationMs: number;
}

/**
 * Clamps a dragged zoom range between its neighbours (zooms never overlap)
 * and to the recording. A move keeps the length, a resize keeps the other edge.
 */
export const clampZoomRange = (
  zooms: readonly ZoomSegment[],
  zoomId: string,
  mode: ZoomDragMode,
  start: number,
  end: number,
  durationMs: number
): { start: number; end: number } | null => {
  const sorted = [...zooms].sort((a, b) => a.start - b.start);
  const index = sorted.findIndex((zoom) => zoom.id === zoomId);
  if (index < 0) {
    return null;
  }
  const current = sorted[index];
  const lower = index > 0 ? sorted[index - 1].end : 0;
  const upper =
    index < sorted.length - 1 ? sorted[index + 1].start : durationMs;
  if (mode === "move") {
    const length = current.end - current.start;
    const from = clamp(start, lower, Math.max(lower, upper - length));
    return { start: from, end: Math.min(upper, from + length) };
  }
  if (mode === "start") {
    const maxStart = Math.max(lower, current.end - MIN_ZOOM_SEGMENT_MS);
    return { start: clamp(start, lower, maxStart), end: current.end };
  }
  const minEnd = Math.min(upper, current.start + MIN_ZOOM_SEGMENT_MS);
  return { start: current.start, end: clamp(end, minEnd, upper) };
};

const settingsActions = ({
  applyEdit,
}: EditorEditContext): Pick<
  EditorEditActions,
  | "updateFrame"
  | "updateCursor"
  | "updateCamera"
  | "updateAudio"
  | "updateZoomSettings"
> => ({
  updateFrame: (patch, label = "Change frame") =>
    applyEdit(
      (edit) => ({ ...edit, frame: { ...edit.frame, ...patch } }),
      label
    ),
  updateCursor: (patch, label = "Change cursor") =>
    applyEdit(
      (edit) => ({ ...edit, cursor: { ...edit.cursor, ...patch } }),
      label
    ),
  updateCamera: (patch, label = "Change camera") =>
    applyEdit(
      (edit) => ({ ...edit, camera: { ...edit.camera, ...patch } }),
      label
    ),
  updateAudio: (patch, label = "Change audio") =>
    applyEdit(
      (edit) => ({ ...edit, audio: { ...edit.audio, ...patch } }),
      label
    ),
  updateZoomSettings: (patch, label = "Change zoom settings") =>
    applyEdit((edit) => ({ ...edit, zoom: { ...edit.zoom, ...patch } }), label),
});

/** A recipe that leaves the edit alone while `flag` of the main track is on. */
const unlessLocked =
  (flag: "locked" | "zoomsLocked", recipe: (edit: VideoEdit) => VideoEdit) =>
  (edit: VideoEdit): VideoEdit =>
    edit.mainTrack?.[flag] ? edit : recipe(edit);

/**
 * `clips` with the transitions they had in `from`, shortened to fit the
 * lengths the clips have now. Clips that are not in `from` keep their own.
 */
const refitTransitions = (
  clips: readonly Clip[],
  from: readonly Clip[]
): Clip[] => {
  const before = new Map(from.map((clip) => [clip.id, clip.transitionIn]));
  return fitTransitions(
    clips.map((clip) => {
      const transitionIn = before.get(clip.id);
      return transitionIn ? { ...clip, transitionIn } : clip;
    })
  );
};

const clipActions = ({
  applyEdit: apply,
  get,
  sourceDurationMs,
}: EditorEditContext): Pick<
  EditorEditActions,
  | "splitAtPlayhead"
  | "removeClip"
  | "trimClipStart"
  | "trimClipEnd"
  | "setClipSpeed"
  | "setClipTransition"
> => {
  // The video lane's lock: clips are not split, trimmed, deleted or retimed.
  const applyEdit = (recipe: (edit: VideoEdit) => VideoEdit, label: string) =>
    apply(unlessLocked("locked", recipe), label);

  // Titles move with the picture they start on. A trim drag sends many edits:
  // when a title's picture is trimmed off and comes back in the same drag, the
  // title must go back too. So the places are read from the edit before this
  // run of clip edits, for as long as nothing else changed clips or tracks.
  // The same goes for transitions, which get shorter when a clip of theirs
  // gets too short: their lengths are read from that edit too.
  let lastRun: { from: VideoEdit; to: VideoEdit } | null = null;
  const editClips = (
    recipe: (clips: readonly Clip[]) => Clip[],
    label: string
  ) =>
    applyEdit((edit) => {
      const from =
        lastRun &&
        deepEqual(lastRun.to.clips, edit.clips) &&
        deepEqual(lastRun.to.tracks, edit.tracks)
          ? lastRun.from
          : edit;
      const clips = refitTransitions(recipe(edit.clips), from.clips);
      const to = followClips(edit, clips, from);
      lastRun = { from, to };
      return to;
    }, label);

  return {
    splitAtPlayhead: () => {
      const { playheadMs, selection } = get();
      if (selection?.kind === "item") {
        get().splitTrackItem(selection.id);
        return;
      }
      editClips((clips) => splitAtOutput(clips, playheadMs), "Split clip");
    },
    removeClip: (clipId) =>
      editClips((clips) => removeClip(clips, clipId), "Delete clip"),
    trimClipStart: (clipId, sourceMs) =>
      editClips((clips) => trimClipStart(clips, clipId, sourceMs), "Trim clip"),
    trimClipEnd: (clipId, sourceMs) =>
      editClips(
        (clips) => trimClipEnd(clips, clipId, sourceMs, sourceDurationMs),
        "Trim clip"
      ),
    setClipSpeed: (clipId, speed) =>
      editClips((clips) => setClipSpeed(clips, clipId, speed), "Change speed"),
    setClipTransition: (clipId, transition) =>
      applyEdit(
        (edit) => setTransition(edit, clipId, transition),
        "Change transition"
      ),
  };
};

const zoomActions = ({
  applyEdit: apply,
  get,
  set,
  sampler,
  sourceDurationMs,
}: EditorEditContext): Pick<
  EditorEditActions,
  | "addZoomAtPlayhead"
  | "updateZoom"
  | "setZoomRange"
  | "removeZoom"
  | "regenerateAutoZooms"
> => {
  // The zoom lane's lock.
  const applyEdit = (recipe: (edit: VideoEdit) => VideoEdit, label: string) =>
    apply(unlessLocked("zoomsLocked", recipe), label);
  return {
    addZoomAtPlayhead: () => {
      const { edit, playheadMs } = get();
      if (edit.mainTrack?.zoomsLocked) {
        return;
      }
      const position = outputToSource(edit.clips, playheadMs);
      if (!position) {
        return;
      }
      const at = position.sourceMs;
      const existing = edit.zooms.find(
        (zoom) => at >= zoom.start && at <= zoom.end
      );
      if (existing) {
        set({ selection: { kind: "zoom", id: existing.id } });
        return;
      }
      const next = [...edit.zooms]
        .sort((a, b) => a.start - b.start)
        .find((zoom) => zoom.start > at);
      const end = Math.min(
        at + NEW_ZOOM_LENGTH_MS,
        next ? next.start : sourceDurationMs
      );
      if (end - at < MIN_ZOOM_SEGMENT_MS) {
        return;
      }
      const zoom: ZoomSegment = {
        id: crypto.randomUUID(),
        start: at,
        end,
        scale: DEFAULT_ZOOM_SCALE,
        focus: sampler.hasData
          ? { mode: "cursor" }
          : { mode: "fixed", x: 0.5, y: 0.5 },
        origin: "manual",
      };
      applyEdit(
        (current) => ({
          ...current,
          zooms: normalizeZooms([...current.zooms, zoom], sourceDurationMs),
        }),
        "Add zoom"
      );
      set({ selection: { kind: "zoom", id: zoom.id } });
    },
    updateZoom: (zoomId, patch, label = "Change zoom") =>
      applyEdit(
        (edit) => ({
          ...edit,
          // A zoom the user touched is theirs: regenerating keeps it.
          zooms: edit.zooms.map((zoom) => {
            if (zoom.id !== zoomId) {
              return zoom;
            }
            const { fromStyle: _style, ...own } = zoom;
            return { ...own, ...patch, origin: "manual" as const };
          }),
        }),
        label
      ),
    setZoomRange: (zoomId, mode, start, end) => {
      const range = clampZoomRange(
        get().edit.zooms,
        zoomId,
        mode,
        start,
        end,
        sourceDurationMs
      );
      if (!range) {
        return;
      }
      get().updateZoom(
        zoomId,
        range,
        mode === "move" ? "Move zoom" : "Resize zoom"
      );
    },
    removeZoom: (zoomId) =>
      applyEdit(
        (edit) => ({
          ...edit,
          zooms: edit.zooms.filter((zoom) => zoom.id !== zoomId),
        }),
        "Delete zoom"
      ),
    regenerateAutoZooms: () => {
      const generated = generateAutoZooms(sampler.presses, sourceDurationMs);
      applyEdit(
        (edit) => ({
          ...edit,
          zooms: replaceAutoZooms(edit.zooms, generated, sourceDurationMs),
        }),
        "Generate zooms"
      );
    },
  };
};

export const createEditActions = (
  context: EditorEditContext
): EditorEditActions => ({
  ...settingsActions(context),
  ...clipActions(context),
  ...zoomActions(context),
});
