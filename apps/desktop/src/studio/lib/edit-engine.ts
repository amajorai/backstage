// Where the video editor's edits live. The store talks to an `EditEngine`
// and nothing else, so the same actions (trim, split, zoom, settings) work
// on two backends:
// - solo (the default): `createLocalEditEngine`, the store's own
//   `UndoHistory`, exactly as before collaboration existed;
// - a collaboration session: the shared document of `collab/`, created by
//   `collab/shared-edit-engine.ts`, with per-user undo and remote edits.

import { UndoHistory } from "@/studio/lib/history";
import type { UndoStep } from "@/studio/lib/saved-undo";
import type { VideoEdit } from "@/studio/types";

/** Called when the edit changed without the store asking (a remote edit). */
export type EditEngineListener = () => void;

export interface EditEngine {
  /** The current edit. */
  readonly present: VideoEdit;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  readonly inTransaction: boolean;
  /**
   * Applies a change as one undo step (or part of the open transaction).
   * Returns true when the edit changed.
   */
  apply: (recipe: (edit: VideoEdit) => VideoEdit, label: string) => boolean;
  /** Opens a transaction (a drag): every change until `end` is one step. */
  begin: () => void;
  /** Closes the transaction. Returns true when it changed the edit. */
  end: (label: string) => boolean;
  /** Returns true when the edit changed. */
  undo: () => boolean;
  /** Returns true when the edit changed. */
  redo: () => boolean;
  /**
   * Changes that did not come from the calls above (another peer's edit).
   * Returns an unsubscribe function.
   */
  subscribe: (listener: EditEngineListener) => () => void;
}

/**
 * The solo engine: a plain undo history, nothing else can change the edit.
 * With `undo`, it starts with that one step behind it.
 */
export const createLocalEditEngine = (
  initial: VideoEdit,
  undo: UndoStep | null = null
): EditEngine => {
  const history = new UndoHistory<VideoEdit>(undo?.edit ?? initial);
  if (undo) {
    history.commit(initial, undo.label);
  }
  return {
    get present() {
      return history.present;
    },
    get canUndo() {
      return history.canUndo;
    },
    get canRedo() {
      return history.canRedo;
    },
    get undoLabel() {
      return history.undoLabel;
    },
    get redoLabel() {
      return history.redoLabel;
    },
    get inTransaction() {
      return history.inTransaction;
    },
    apply: (recipe, label) => history.commit(recipe(history.present), label),
    begin: () => history.begin(),
    end: (label) => history.end(label),
    undo: () => history.undo() !== null,
    redo: () => history.redo() !== null,
    subscribe: () => () => undefined,
  };
};
