// State of ONE open video project. Created by `createVideoEditorStore` and
// handed down through `VideoEditorProvider`, never a global singleton: two
// video tabs each have their own store, history and autosave timer.
//
// Every change to the edit goes through an edit engine (`lib/edit-engine.ts`):
// solo, the undo history (`lib/history.ts`); in a collaboration session, the
// shared document (`collab/`), set with `setEditEngine`. A drag wraps its
// updates in `begin()` / `end(label)` so it is one undo step.

import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
} from "react";
import { createStore, type StoreApi, useStore } from "zustand";
import type { RemotePeer, SessionStatus } from "@/collab/session";
import { logger } from "@/lib/logger";
import { replaceTranscript } from "@/studio/ai/transcript";
import { type CursorSampler, createCursorSampler } from "@/studio/lib/cursor";
import {
  createLocalEditEngine,
  type EditEngine,
} from "@/studio/lib/edit-engine";
import { deepEqual } from "@/studio/lib/history";
import { clamp } from "@/studio/lib/math";
import { saveProject } from "@/studio/lib/project-storage";
import {
  outputDuration,
  outputToSource,
  removeClip as removeClipFromTimeline,
  setClipSpeed as setClipSpeedOnTimeline,
  splitAtOutput,
  trimClipEnd as trimClipEndOnTimeline,
  trimClipStart as trimClipStartOnTimeline,
} from "@/studio/lib/timeline";
import {
  generateAutoZooms,
  MIN_ZOOM_SEGMENT_MS,
  normalizeZooms,
  replaceAutoZooms,
} from "@/studio/lib/zoom";
import {
  type AudioSettings,
  type CameraSettings,
  type CursorSettings,
  type CursorTrackFile,
  DEFAULT_ZOOM_SCALE,
  type FrameStyle,
  type StudioProject,
  type Transcript,
  type VideoEdit,
  type ZoomSegment,
  type ZoomSettings,
} from "@/studio/types";

export const AUTOSAVE_DELAY_MS = 800;
export const MIN_PX_PER_SECOND = 2;
export const MAX_PX_PER_SECOND = 2000;
export const DEFAULT_PX_PER_SECOND = 60;
/** Length (source time) of a zoom added at the playhead. */
export const NEW_ZOOM_LENGTH_MS = 2500;
/** Room left after the end of the video when the timeline is fitted. */
const TIMELINE_FIT_MARGIN_PX = 32;

export type EditorSelection =
  | { kind: "clip"; id: string }
  | { kind: "zoom"; id: string }
  | null;

export type SaveState = "saved" | "pending" | "saving" | "error";

/** Asset URLs of the project's media files (`mediaUrl`), null when absent. */
export interface EditorMediaUrls {
  display: string;
  camera: string | null;
  microphone: string | null;
  systemAudio: string | null;
}

/**
 * What the UI shows of a collaboration session: who is here and where they
 * are. Ephemeral, never saved. Null when there is no session (always, solo).
 */
export interface EditorCollabView {
  role: "host" | "guest";
  status: SessionStatus;
  /** The other people in the session, with their presence. */
  peers: readonly RemotePeer[];
  /** Why the session failed (an incompatible app version), or null. */
  error: string | null;
}

/** Which part of a zoom segment a drag moves. */
export type ZoomDragMode = "move" | "start" | "end";

export interface VideoEditorState {
  projectDir: string;
  /** Project metadata and sources. Its `edit` is NOT kept current: read `edit`. */
  project: StudioProject;
  /** The current edit settings. */
  edit: VideoEdit;
  cursorTrack: CursorTrackFile | null;
  media: EditorMediaUrls;
  /** Built once from the cursor track; `hasData` is false without one. */
  sampler: CursorSampler;
  /** Playhead in output time (ms). */
  playheadMs: number;
  playing: boolean;
  selection: EditorSelection;
  /** Timeline zoom level. */
  pxPerSecond: number;
  /** Visible width of the timeline tracks in CSS pixels (set by the timeline). */
  timelineWidth: number;
  /**
   * True while the timeline shows the whole video ("fit"). It then stays
   * fitted when the window or a panel is resized; zooming by hand ends it.
   */
  timelineFitted: boolean;
  /** True when there are changes that are not on disk yet. */
  dirty: boolean;
  saveState: SaveState;
  saveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  /** The collaboration session, or null (solo). */
  collab: EditorCollabView | null;

  // Transport and view
  setPlayhead: (outputMs: number) => void;
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  select: (selection: EditorSelection) => void;
  setPxPerSecond: (pxPerSecond: number) => void;
  setTimelineWidth: (width: number) => void;
  /** Zooms the timeline so the whole video fits its visible width. */
  fitTimeline: () => void;

  // History
  begin: () => void;
  end: (label: string) => void;
  undo: () => void;
  redo: () => void;
  /** Applies any change to the edit as one history entry (or part of a transaction). */
  applyEdit: (recipe: (edit: VideoEdit) => VideoEdit, label: string) => void;

  // Collaboration (see `collab/video-editor-collab.ts`)
  /**
   * Moves editing onto `engine` (a collaboration session's shared edit), or
   * back to a fresh solo history of the current edit with null.
   */
  setEditEngine: (engine: EditEngine | null) => void;
  setCollabView: (view: EditorCollabView | null) => void;

  // Settings
  updateFrame: (patch: Partial<FrameStyle>, label?: string) => void;
  updateCursor: (patch: Partial<CursorSettings>, label?: string) => void;
  updateCamera: (patch: Partial<CameraSettings>, label?: string) => void;
  updateAudio: (patch: Partial<AudioSettings>, label?: string) => void;
  updateZoomSettings: (patch: Partial<ZoomSettings>, label?: string) => void;
  rename: (name: string) => void;
  /**
   * Stores a transcript in the project, in place of the one of its audio
   * source. Saved like a rename: not an undo step, so Ctrl+Z after a long
   * transcription never throws it away.
   */
  setTranscript: (transcript: Transcript) => void;

  // Clips
  splitAtPlayhead: () => void;
  removeClip: (clipId: string) => void;
  trimClipStart: (clipId: string, sourceMs: number) => void;
  trimClipEnd: (clipId: string, sourceMs: number) => void;
  setClipSpeed: (clipId: string, speed: number) => void;

  // Zooms
  addZoomAtPlayhead: () => void;
  updateZoom: (
    zoomId: string,
    patch: Partial<Omit<ZoomSegment, "id">>,
    label?: string
  ) => void;
  setZoomRange: (
    zoomId: string,
    mode: ZoomDragMode,
    start: number,
    end: number
  ) => void;
  removeZoom: (zoomId: string) => void;
  regenerateAutoZooms: () => void;

  /** Deletes the selected clip or zoom. */
  removeSelection: () => void;

  // Persistence
  /** Saves now (cancels a pending autosave). */
  save: () => Promise<void>;
  /** Saves pending changes and stops the autosave timer. Safe to call twice. */
  dispose: () => Promise<void>;
}

export type VideoEditorStore = StoreApi<VideoEditorState>;

export interface CreateVideoEditorStoreOptions {
  projectDir: string;
  project: StudioProject;
  cursorTrack: CursorTrackFile | null;
  media: EditorMediaUrls;
  /** Writes the project; tests pass a fake. Defaults to `saveProject`. */
  saveFn?: (
    projectDir: string,
    project: StudioProject
  ) => Promise<StudioProject>;
  autosaveDelayMs?: number;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Drops a selection whose clip or zoom no longer exists. */
const validSelection = (
  selection: EditorSelection,
  edit: VideoEdit
): EditorSelection => {
  if (!selection) {
    return null;
  }
  if (selection.kind === "clip") {
    return edit.clips.some((clip) => clip.id === selection.id)
      ? selection
      : null;
  }
  return edit.zooms.some((zoom) => zoom.id === selection.id) ? selection : null;
};

/**
 * Clamps a dragged zoom range between its neighbours (zooms never overlap)
 * and to the recording. A move keeps the length, a resize keeps the other edge.
 */
const clampZoomRange = (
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

export const createVideoEditorStore = (
  options: CreateVideoEditorStoreOptions
): VideoEditorStore => {
  const { projectDir, cursorTrack } = options;
  const saveFn = options.saveFn ?? saveProject;
  const autosaveDelayMs = options.autosaveDelayMs ?? AUTOSAVE_DELAY_MS;
  const sourceDurationMs = options.project.sources.display.durationMs;
  let engine: EditEngine = createLocalEditEngine(options.project.edit);
  let unsubscribeEngine: () => void = () => undefined;
  const sampler = createCursorSampler(cursorTrack, sourceDurationMs);

  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let saveQueued = false;

  return createStore<VideoEditorState>()((set, get) => {
    const historyFlags = () => ({
      canUndo: engine.canUndo,
      canRedo: engine.canRedo,
      undoLabel: engine.undoLabel,
      redoLabel: engine.redoLabel,
    });

    const clearAutosave = (): void => {
      if (autosaveTimer !== null) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
      }
    };

    const performSave = async (): Promise<void> => {
      const { project, edit } = get();
      set({ saveState: "saving", saveError: null });
      try {
        const written = await saveFn(projectDir, { ...project, edit });
        const now = get();
        // A rename or a new transcript replaces the project object.
        const changedMeanwhile = now.edit !== edit || now.project !== project;
        set({
          project: {
            ...now.project,
            schemaVersion: written.schemaVersion,
            updatedAt: written.updatedAt,
          },
          dirty: changedMeanwhile,
          saveState: changedMeanwhile ? "pending" : "saved",
        });
      } catch (error) {
        logger.error(
          { err: error, projectDir },
          "[VideoEditor] Failed to save project"
        );
        set({ saveState: "error", saveError: errorMessage(error) });
      }
    };

    const saveNow = async (): Promise<void> => {
      clearAutosave();
      if (inFlight) {
        saveQueued = true;
        return await inFlight;
      }
      inFlight = performSave();
      try {
        await inFlight;
      } finally {
        inFlight = null;
      }
      if (saveQueued) {
        saveQueued = false;
        await saveNow();
      }
    };

    const scheduleAutosave = (): void => {
      clearAutosave();
      autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        saveNow().catch(() => undefined);
      }, autosaveDelayMs);
    };

    /** Mirrors the engine into the state after any change of the present. */
    const syncFromEngine = (changed: boolean): void => {
      const edit = engine.present;
      const duration = outputDuration(edit.clips);
      const { playheadMs, selection } = get();
      set({
        edit,
        playheadMs: clamp(playheadMs, 0, duration),
        selection: validSelection(selection, edit),
        ...historyFlags(),
      });
      // Inside a drag the autosave waits for `end()`.
      if (changed && !engine.inTransaction) {
        set({ dirty: true, saveState: "pending" });
        scheduleAutosave();
      }
    };

    const applyEdit = (
      recipe: (edit: VideoEdit) => VideoEdit,
      label: string
    ): void => {
      if (engine.apply(recipe, label)) {
        syncFromEngine(true);
      }
    };

    const setEditEngine = (next: EditEngine | null): void => {
      // A drag that is still open ends here, on the engine it began on.
      while (engine.inTransaction) {
        engine.end("Edit");
      }
      unsubscribeEngine();
      const before = get().edit;
      engine = next ?? createLocalEditEngine(before);
      unsubscribeEngine = engine.subscribe(() => syncFromEngine(true));
      syncFromEngine(!deepEqual(before, engine.present));
    };

    return {
      projectDir,
      project: options.project,
      edit: engine.present,
      cursorTrack,
      media: options.media,
      sampler,
      playheadMs: 0,
      playing: false,
      selection: null,
      pxPerSecond: DEFAULT_PX_PER_SECOND,
      timelineWidth: 0,
      timelineFitted: true,
      dirty: false,
      saveState: "saved",
      saveError: null,
      ...historyFlags(),
      collab: null,

      setPlayhead: (outputMs) => {
        const duration = outputDuration(get().edit.clips);
        const next = clamp(
          Number.isFinite(outputMs) ? outputMs : 0,
          0,
          duration
        );
        if (next !== get().playheadMs) {
          set({ playheadMs: next });
        }
      },
      setPlaying: (playing) => {
        if (playing === get().playing) {
          return;
        }
        if (playing) {
          // Play from the start again when the playhead sits at the end.
          const duration = outputDuration(get().edit.clips);
          if (get().playheadMs >= duration - 1) {
            set({ playheadMs: 0 });
          }
        }
        set({ playing });
      },
      togglePlaying: () => get().setPlaying(!get().playing),
      select: (selection) => set({ selection }),
      setPxPerSecond: (pxPerSecond) =>
        set({
          pxPerSecond: clamp(pxPerSecond, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND),
          timelineFitted: false,
        }),
      setTimelineWidth: (width) => {
        const next = Math.max(0, Math.round(width));
        if (next === get().timelineWidth) {
          return;
        }
        set({ timelineWidth: next });
        if (get().timelineFitted) {
          get().fitTimeline();
        }
      },
      fitTimeline: () => {
        const { timelineWidth, edit } = get();
        const seconds = outputDuration(edit.clips) / 1000;
        if (timelineWidth <= 0 || seconds <= 0) {
          return;
        }
        set({
          pxPerSecond: clamp(
            (timelineWidth - TIMELINE_FIT_MARGIN_PX) / seconds,
            MIN_PX_PER_SECOND,
            MAX_PX_PER_SECOND
          ),
          timelineFitted: true,
        });
      },

      begin: () => {
        engine.begin();
        set(historyFlags());
      },
      end: (label) => {
        const added = engine.end(label);
        set(historyFlags());
        if (added) {
          set({ dirty: true, saveState: "pending" });
          scheduleAutosave();
        }
      },
      undo: () => {
        if (engine.undo()) {
          syncFromEngine(true);
        }
      },
      redo: () => {
        if (engine.redo()) {
          syncFromEngine(true);
        }
      },
      applyEdit,
      setEditEngine,
      setCollabView: (view) => set({ collab: view }),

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
        applyEdit(
          (edit) => ({ ...edit, zoom: { ...edit.zoom, ...patch } }),
          label
        ),
      rename: (name) => {
        const trimmed = name.trim();
        if (!trimmed || trimmed === get().project.name) {
          return;
        }
        set({
          project: { ...get().project, name: trimmed },
          dirty: true,
          saveState: "pending",
        });
        scheduleAutosave();
      },
      setTranscript: (transcript) => {
        const { project } = get();
        set({
          project: {
            ...project,
            transcripts: replaceTranscript(project.transcripts, transcript),
          },
          dirty: true,
          saveState: "pending",
        });
        scheduleAutosave();
      },

      splitAtPlayhead: () => {
        const { playheadMs } = get();
        applyEdit(
          (edit) => ({ ...edit, clips: splitAtOutput(edit.clips, playheadMs) }),
          "Split clip"
        );
      },
      removeClip: (clipId) =>
        applyEdit(
          (edit) => ({
            ...edit,
            clips: removeClipFromTimeline(edit.clips, clipId),
          }),
          "Delete clip"
        ),
      trimClipStart: (clipId, sourceMs) =>
        applyEdit(
          (edit) => ({
            ...edit,
            clips: trimClipStartOnTimeline(edit.clips, clipId, sourceMs),
          }),
          "Trim clip"
        ),
      trimClipEnd: (clipId, sourceMs) =>
        applyEdit(
          (edit) => ({
            ...edit,
            clips: trimClipEndOnTimeline(
              edit.clips,
              clipId,
              sourceMs,
              sourceDurationMs
            ),
          }),
          "Trim clip"
        ),
      setClipSpeed: (clipId, speed) =>
        applyEdit(
          (edit) => ({
            ...edit,
            clips: setClipSpeedOnTimeline(edit.clips, clipId, speed),
          }),
          "Change speed"
        ),

      addZoomAtPlayhead: () => {
        const { edit, playheadMs } = get();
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
            zooms: edit.zooms.map((zoom) =>
              zoom.id === zoomId
                ? { ...zoom, ...patch, origin: "manual" as const }
                : zoom
            ),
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

      removeSelection: () => {
        const { selection } = get();
        if (!selection) {
          return;
        }
        if (selection.kind === "clip") {
          get().removeClip(selection.id);
        } else {
          get().removeZoom(selection.id);
        }
      },

      save: () => saveNow(),
      dispose: async () => {
        const hadTimer = autosaveTimer !== null;
        clearAutosave();
        if (hadTimer || get().dirty) {
          await saveNow();
        } else if (inFlight) {
          await inFlight;
        }
      },
    };
  });
};

// ---------------------------------------------------------------------------
// React binding
// ---------------------------------------------------------------------------

const VideoEditorContext = createContext<VideoEditorStore | null>(null);

interface VideoEditorProviderProps {
  store: VideoEditorStore;
  children: ReactNode;
}

/**
 * Provides one project's store to the editor tree. On unmount it saves any
 * pending change (the autosave timer would otherwise be lost).
 */
export const VideoEditorProvider = ({
  store,
  children,
}: VideoEditorProviderProps) => {
  useEffect(
    () => () => {
      store
        .getState()
        .dispose()
        .catch(() => undefined);
    },
    [store]
  );
  return createElement(VideoEditorContext.Provider, { value: store }, children);
};

/** The store of the surrounding `VideoEditorProvider`, for imperative reads. */
export const useVideoEditorStore = (): VideoEditorStore => {
  const store = useContext(VideoEditorContext);
  if (!store) {
    throw new Error("useVideoEditor must be used inside VideoEditorProvider");
  }
  return store;
};

/**
 * Subscribes to a slice of the editor state. Return stored values or
 * primitives from the selector; a new object or array on every call would
 * re-render forever.
 */
export const useVideoEditor = <T>(
  selector: (state: VideoEditorState) => T
): T => useStore(useVideoEditorStore(), selector);
