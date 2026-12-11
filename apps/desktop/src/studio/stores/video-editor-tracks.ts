// The video editor's edits of the lanes beside the clips: titles and other
// items on overlay and audio tracks, the lanes' hide, mute and lock flags,
// and the sound of a clip (its lane under the video). Like the named edits
// of `video-editor-edits.ts`, each one is a recipe handed to `applyEdit`, so
// it is one undo step on whichever edit engine the store runs on.

import { mainTrackDuration } from "@/studio/lib/editing/main-track";
import { editingContextOf } from "@/studio/lib/editing/media";
import {
  patchSegment,
  type SegmentEdge,
  type SegmentPatch,
} from "@/studio/lib/editing/segments";
import {
  deleteItems,
  findItem,
  itemEnd,
  moveItem,
  placeItem,
  setTrackFlags,
  splitItem,
  trimItem,
  updateItem,
} from "@/studio/lib/editing/tracks";
import { DEFAULT_TITLE_LOOK } from "@/studio/presets/built-in-titles";
import {
  applyTitleStyle,
  type TitleStyle,
  titleFromStyle,
} from "@/studio/presets/title-style";
import {
  DEFAULT_TITLE_DURATION_MS,
  type MainTrackFlags,
  MIN_ITEM_MS,
  type TextItem,
  type VideoEdit,
} from "@/studio/types";

/** What is selected on the timeline. */
export type EditorSelection =
  | { kind: "clip"; id: string }
  | { kind: "zoom"; id: string }
  /** An item (a title) on an overlay or audio track. */
  | { kind: "item"; id: string }
  /** The sound of a main-track clip, on the recording's audio lane. */
  | { kind: "audio"; id: string }
  | null;

/** The sound settings of a clip that its audio lane edits. */
export type ClipAudioPatch = Pick<
  SegmentPatch,
  "volume" | "muted" | "fadeInMs" | "fadeOutMs"
>;

export interface EditorTrackActions {
  /**
   * Adds a title at the playhead on an overlay track (in `look`, the big
   * headline when absent) and selects it.
   */
  addTitle: (look?: TitleStyle) => void;
  /** Restyles the selected title with `look`, or adds a title in it. */
  applyTitleLook: (look: TitleStyle) => void;
  updateTitle: (
    itemId: string,
    recipe: (item: TextItem) => TextItem,
    label?: string
  ) => void;
  /** Moves an item to `start` (output ms), back onto `trackId` when it has room. */
  moveTrackItem: (itemId: string, start: number, trackId?: string) => void;
  /** Puts one edge of an item at `edgeMs` (output ms), within its neighbours. */
  setTrackItemEdge: (itemId: string, edge: SegmentEdge, edgeMs: number) => void;
  /** Splits an item at the playhead and selects the right part. */
  splitTrackItem: (itemId: string) => void;
  removeTrackItem: (itemId: string) => void;
  /** Hide, mute or lock a lane: an overlay or audio track, or `"main"`. */
  setLaneFlags: (trackId: string, flags: MainTrackFlags, label: string) => void;
  /** Changes the sound of a clip; refused while the audio lane is locked. */
  updateClipAudio: (
    clipId: string,
    patch: ClipAudioPatch,
    label?: string
  ) => void;
}

export interface EditorTrackContext {
  applyEdit: (recipe: (edit: VideoEdit) => VideoEdit, label: string) => void;
  get: () => {
    edit: VideoEdit;
    playheadMs: number;
    selection: EditorSelection;
    project: Parameters<typeof editingContextOf>[0];
  };
  select: (selection: EditorSelection) => void;
}

/** Shortest title that is still cut to end with the video. */
const MIN_FITTED_TITLE_MS = 1000;

/**
 * Length of a new title at `start`: the default, cut short so it ends with
 * the video. Within a second of the end (an end card after the video) it
 * keeps the default length.
 */
export const newTitleDuration = (start: number, videoEnd: number): number => {
  const room = videoEnd - start;
  return room >= MIN_FITTED_TITLE_MS
    ? Math.min(DEFAULT_TITLE_DURATION_MS, room)
    : DEFAULT_TITLE_DURATION_MS;
};

/** Drops a selection whose clip, zoom or item no longer exists. */
export const validSelection = (
  selection: EditorSelection,
  edit: VideoEdit
): EditorSelection => {
  if (!selection) {
    return null;
  }
  switch (selection.kind) {
    case "clip":
    case "audio":
      return edit.clips.some((clip) => clip.id === selection.id)
        ? selection
        : null;
    case "zoom":
      return edit.zooms.some((zoom) => zoom.id === selection.id)
        ? selection
        : null;
    default:
      return findItem(edit, selection.id) ? selection : null;
  }
};

/** The selected title, or null when the selection is something else. */
export const selectedTitle = (
  edit: VideoEdit,
  selection: EditorSelection
): TextItem | null => {
  if (selection?.kind !== "item") {
    return null;
  }
  const item = findItem(edit, selection.id)?.item;
  return item?.type === "text" ? item : null;
};

const LABELS = {
  add: "Add title",
  style: "Apply title preset",
  edit: "Edit title",
  move: "Move item",
  trim: "Trim item",
  split: "Split item",
  remove: "Delete item",
  audio: "Change clip audio",
} as const;

export const createTrackActions = ({
  applyEdit,
  get,
  select,
}: EditorTrackContext): EditorTrackActions => {
  const context = () => editingContextOf(get().project);

  const addTitle = (look: TitleStyle = DEFAULT_TITLE_LOOK): void => {
    const { playheadMs, edit: current } = get();
    const ids = context();
    const start = Math.max(0, Math.round(playheadMs));
    const item = titleFromStyle(
      look,
      ids.createId(),
      start,
      newTitleDuration(start, mainTrackDuration(current.clips))
    );
    applyEdit(
      (edit) => placeItem(edit, ids, item, { kind: "overlay" }).edit,
      LABELS.add
    );
    if (findItem(get().edit, item.id)) {
      select({ kind: "item", id: item.id });
    }
  };

  const updateTitle: EditorTrackActions["updateTitle"] = (
    itemId,
    recipe,
    label = LABELS.edit
  ) =>
    applyEdit(
      (edit) =>
        updateItem(edit, itemId, (item) =>
          item.type === "text" ? recipe(item) : item
        ),
      label
    );

  return {
    addTitle,
    applyTitleLook: (look) => {
      const title = selectedTitle(get().edit, get().selection);
      if (title) {
        updateTitle(
          title.id,
          (item) => applyTitleStyle(item, look),
          LABELS.style
        );
      } else {
        addTitle(look);
      }
    },
    updateTitle,
    moveTrackItem: (itemId, start, trackId) =>
      applyEdit(
        (edit) =>
          moveItem(edit, context(), itemId, Math.round(start), trackId)?.edit ??
          edit,
        LABELS.move
      ),
    setTrackItemEdge: (itemId, edge, edgeMs) =>
      applyEdit((edit) => {
        const location = findItem(edit, itemId);
        if (!location) {
          return edit;
        }
        const { item } = location;
        const current = edge === "start" ? item.start : itemEnd(item);
        const target =
          edge === "start"
            ? Math.min(edgeMs, itemEnd(item) - MIN_ITEM_MS)
            : Math.max(edgeMs, item.start + MIN_ITEM_MS);
        return trimItem(
          edit,
          context(),
          itemId,
          edge,
          Math.round(target - current)
        );
      }, LABELS.trim),
    splitTrackItem: (itemId) => {
      let newId: string | null = null;
      const { playheadMs } = get();
      applyEdit((edit) => {
        const split = splitItem(edit, context(), itemId, playheadMs);
        newId = split.newId;
        return split.edit;
      }, LABELS.split);
      if (newId) {
        select({ kind: "item", id: newId });
      }
    },
    removeTrackItem: (itemId) =>
      applyEdit((edit) => deleteItems(edit, [itemId]), LABELS.remove),
    setLaneFlags: (trackId, flags, label) =>
      applyEdit((edit) => setTrackFlags(edit, trackId, flags), label),
    updateClipAudio: (clipId, patch, label = LABELS.audio) =>
      applyEdit(
        (edit) =>
          edit.mainTrack?.audioLocked
            ? edit
            : {
                ...edit,
                // Sound settings never change a clip's length: no ripple.
                clips: edit.clips.map((clip) =>
                  clip.id === clipId ? patchSegment(clip, patch) : clip
                ),
              },
        label
      ),
  };
};
