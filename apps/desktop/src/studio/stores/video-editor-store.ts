// State of ONE open video project. Created by `createVideoEditorStore` and
// handed down through `VideoEditorProvider`, never a global singleton: two
// video tabs each have their own store, history and autosave timer.
//
// Every change to the edit goes through an edit engine (`lib/edit-engine.ts`):
// solo, the undo history (`lib/history.ts`); in a collaboration session, the
// shared document (`collab/`), set with `setEditEngine`. A drag wraps its
// updates in `begin()` / `end(label)` so it is one undo step.
//
// Beside this file: the named edits (`video-editor-edits.ts`), the edits of
// titles and lanes (`video-editor-tracks.ts`) and saving
// (`video-editor-autosave.ts`).

import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
} from "react";
import { createStore, type StoreApi, useStore } from "zustand";
import type { RemotePeer } from "@/collab/presence";
import type { PeerIdentity } from "@/collab/protocol";
import type { SessionStatus } from "@/collab/session-types";
import { replaceTranscript } from "@/studio/ai/transcript";
import { type CursorSampler, createCursorSampler } from "@/studio/lib/cursor";
import {
  createLocalEditEngine,
  type EditEngine,
} from "@/studio/lib/edit-engine";
import { timelineDuration } from "@/studio/lib/editing/frame";
import { deepEqual } from "@/studio/lib/history";
import { clamp } from "@/studio/lib/math";
import { saveProject } from "@/studio/lib/project-storage";
import { takeSavedUndo } from "@/studio/lib/saved-undo";
import {
  createEditorAutosave,
  type EditorAutosave,
  mountVideoEditor,
} from "@/studio/stores/video-editor-autosave";
import { createEditActions } from "@/studio/stores/video-editor-edits";
import {
  createTrackActions,
  type EditorSelection,
  type EditorTrackActions,
  validSelection,
} from "@/studio/stores/video-editor-tracks";
import type {
  AudioSettings,
  CameraSettings,
  CursorSettings,
  CursorTrackFile,
  FrameStyle,
  RecordingProject,
  StudioProject,
  Transcript,
  Transition,
  VideoEdit,
  ZoomSegment,
  ZoomSettings,
} from "@/studio/types";

export const AUTOSAVE_DELAY_MS = 800;
export const MIN_PX_PER_SECOND = 2;
export const MAX_PX_PER_SECOND = 2000;
export const DEFAULT_PX_PER_SECOND = 60;
/** Length (source time) of a zoom added at the playhead. */
export const NEW_ZOOM_LENGTH_MS = 2500;
/** Room left after the end of the video when the timeline is fitted. */
const TIMELINE_FIT_MARGIN_PX = 32;

export type { EditorSelection } from "@/studio/stores/video-editor-tracks";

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
  /** This user (peer id and how the others see them). */
  self: { peerId: string; user: PeerIdentity };
  /** The other people in the session, with their presence. */
  peers: readonly RemotePeer[];
  /** Why the session failed (an incompatible app version), or null. */
  error: string | null;
}

/** Which part of a zoom segment a drag moves. */
export type ZoomDragMode = "move" | "start" | "end";

export interface VideoEditorState
  extends EditorTrackActions,
    Pick<EditorAutosave, "open" | "dispose"> {
  projectDir: string;
  /** Project metadata and sources. Its `edit` is NOT kept current: read `edit`. */
  project: RecordingProject;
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
  /** The tab was closed: nothing is saved any more and jobs have to stop. */
  closed: boolean;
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
   * Links the project to the image design it opens as (see
   * `lib/design-timeline.ts`). Saved like a rename, not an undo step.
   */
  setDesignId: (designId: string) => void;
  /**
   * Stores a transcript in the project, in place of the one of its audio
   * source. Saved like a rename: not an undo step, so Ctrl+Z after a long
   * transcription never throws it away.
   */
  setTranscript: (transcript: Transcript) => void;

  // Clips
  /** Splits the selected title or item at the playhead, else the clip there. */
  splitAtPlayhead: () => void;
  removeClip: (clipId: string) => void;
  trimClipStart: (clipId: string, sourceMs: number) => void;
  trimClipEnd: (clipId: string, sourceMs: number) => void;
  setClipSpeed: (clipId: string, speed: number) => void;
  /** Sets or removes (null) the transition into a clip. */
  setClipTransition: (clipId: string, transition: Transition | null) => void;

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

  /** Deletes the selected clip, zoom or item. */
  removeSelection: () => void;

  // Persistence
  /** Saves now (cancels a pending autosave). */
  save: () => Promise<void>;
}

export type VideoEditorStore = StoreApi<VideoEditorState>;

export interface CreateVideoEditorStoreOptions {
  projectDir: string;
  /** Only a project with a recording opens in this editor (`hasRecording`). */
  project: RecordingProject;
  cursorTrack: CursorTrackFile | null;
  media: EditorMediaUrls;
  /** Writes the project; tests pass a fake. Defaults to `saveProject`. */
  saveFn?: (
    projectDir: string,
    project: RecordingProject
  ) => Promise<StudioProject>;
  autosaveDelayMs?: number;
}

export const createVideoEditorStore = (
  options: CreateVideoEditorStoreOptions
): VideoEditorStore => {
  const { projectDir, cursorTrack } = options;
  const { project, undo } = takeSavedUndo(options.project);
  const sourceDurationMs = project.sources.display.durationMs;
  let engine: EditEngine = createLocalEditEngine(project.edit, undo);
  let unsubscribeEngine: () => void = () => undefined;
  const sampler = createCursorSampler(cursorTrack, sourceDurationMs);

  return createStore<VideoEditorState>()((set, get) => {
    const historyFlags = () => ({
      canUndo: engine.canUndo,
      canRedo: engine.canRedo,
      undoLabel: engine.undoLabel,
      redoLabel: engine.redoLabel,
    });
    const autosave = createEditorAutosave({
      projectDir,
      saveFn: options.saveFn ?? saveProject,
      delayMs: options.autosaveDelayMs ?? AUTOSAVE_DELAY_MS,
      get,
      set,
    });

    /** Mirrors the engine into the state after any change of the present. */
    const syncFromEngine = (changed: boolean): void => {
      const edit = engine.present;
      const duration = timelineDuration(edit);
      const { playheadMs, selection } = get();
      set({
        edit,
        playheadMs: clamp(playheadMs, 0, duration),
        selection: validSelection(selection, edit),
        ...historyFlags(),
      });
      // Inside a drag the autosave waits for `end()`.
      if (changed && !engine.inTransaction) {
        autosave.markDirty();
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
      project,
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
      closed: false,
      ...historyFlags(),
      collab: null,

      setPlayhead: (outputMs) => {
        const duration = timelineDuration(get().edit);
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
          const duration = timelineDuration(get().edit);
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
        const seconds = timelineDuration(edit) / 1000;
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
          autosave.markDirty();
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

      ...createEditActions({ applyEdit, get, set, sampler, sourceDurationMs }),
      ...createTrackActions({
        applyEdit,
        get,
        select: (selection) => set({ selection }),
      }),
      rename: (name) => {
        const trimmed = name.trim();
        if (!trimmed || trimmed === get().project.name) {
          return;
        }
        set({ project: { ...get().project, name: trimmed } });
        autosave.markDirty();
      },
      setDesignId: (designId) => {
        if (!designId || designId === get().project.designId) {
          return;
        }
        set({ project: { ...get().project, designId } });
        autosave.markDirty();
      },
      setTranscript: (transcript) => {
        const { project } = get();
        set({
          project: {
            ...project,
            transcripts: replaceTranscript(project.transcripts, transcript),
          },
        });
        autosave.markDirty();
      },

      removeSelection: () => {
        const { selection } = get();
        if (!selection) {
          return;
        }
        if (selection.kind === "clip") {
          get().removeClip(selection.id);
        } else if (selection.kind === "zoom") {
          get().removeZoom(selection.id);
        } else if (selection.kind === "item") {
          get().removeTrackItem(selection.id);
        }
      },

      save: () => autosave.saveNow(),
      open: autosave.open,
      dispose: autosave.dispose,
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
  useEffect(() => mountVideoEditor(store), [store]);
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

/** The same, or null outside an editor (the Styles page shares some fields). */
export const useOptionalVideoEditorStore = (): VideoEditorStore | null =>
  useContext(VideoEditorContext);

/**
 * Subscribes to a slice of the editor state. Return stored values or
 * primitives from the selector; a new object or array on every call would
 * re-render forever.
 */
export const useVideoEditor = <T>(
  selector: (state: VideoEditorState) => T
): T => useStore(useVideoEditorStore(), selector);
