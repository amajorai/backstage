// The video editor's `EditEngine` on a collaboration document: every edit of
// the store becomes a change of the shared Loro document, undo and redo only
// touch this user's own changes, and other peers' edits (with the
// validator's fixes) reach the store through `subscribe`.

import type { CollabDocument } from "@/collab/document";
import type { EditEngine, EditEngineListener } from "@/studio/lib/edit-engine";
import { deepEqual } from "@/studio/lib/history";
import type { VideoEdit } from "@/studio/types";

/**
 * `fallback` is what the editor shows while the document is still empty (a
 * guest before the host's snapshot arrives). Until then the editor is read
 * only: a guest must never write its own copy of the project into the
 * session (see `editToDoc`). A viewer's document is read only for good.
 */
export const createSharedEditEngine = (
  document: CollabDocument,
  fallback: VideoEdit
): EditEngine => {
  const listeners = new Set<EditEngineListener>();
  /** The edit when the open transaction began. */
  let transactionBase: VideoEdit | null = null;

  const present = (): VideoEdit =>
    document.hasContent ? document.edit : fallback;

  document.subscribe((_edit, source) => {
    // Local edits, undo and redo are reported by the calls that made them.
    if (source !== "remote") {
      return;
    }
    for (const listener of listeners) {
      listener();
    }
  });

  return {
    get present() {
      return present();
    },
    get canUndo() {
      return document.history.canUndo;
    },
    get canRedo() {
      return document.history.canRedo;
    },
    get undoLabel() {
      return document.history.undoLabel;
    },
    get redoLabel() {
      return document.history.redoLabel;
    },
    get inTransaction() {
      return document.history.inTransaction;
    },
    apply: (recipe, label) => {
      if (document.readOnly || !document.hasContent) {
        return false;
      }
      const before = document.edit;
      document.applyEdit(recipe, label);
      return document.edit !== before;
    },
    begin: () => {
      if (!document.history.inTransaction) {
        transactionBase = present();
      }
      document.begin();
    },
    end: (label) => {
      if (!document.history.inTransaction) {
        return false;
      }
      // Compared before `end`, which imports what other peers sent during
      // the drag: only this user's own change counts.
      const base = transactionBase;
      const changed = base !== null && !deepEqual(base, present());
      document.end(label);
      if (!document.history.inTransaction) {
        transactionBase = null;
        return changed;
      }
      return false;
    },
    undo: () => document.undo(),
    redo: () => document.redo(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
