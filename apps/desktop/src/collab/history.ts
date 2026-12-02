// Per-user undo on the shared document, with the shape of the editor's own
// `UndoHistory`: one step per action, `begin()` / `end(label)` around a drag
// to make it ONE step, and a label per step ("Trim clip").
//
// Built on Loro's UndoManager, which only ever reverts this peer's own
// changes and rebases them over what others did meanwhile: undoing my trim
// never undoes your zoom. Validator fixes and the initial write are not
// undo steps (excluded by origin).

import { type LoroDoc, UndoManager } from "loro-crdt";
import { NORMALIZE_ORIGIN } from "@/collab/normalize";
import { INIT_ORIGIN } from "@/collab/schema";
import { DEFAULT_HISTORY_LIMIT } from "@/studio/lib/history";

/** Commit origin of edits made by this user. */
export const LOCAL_ORIGIN = "collab:local";

export interface CollabHistoryOptions {
  /** Steps kept before the oldest is dropped. */
  limit?: number;
}

export class CollabHistory {
  private readonly manager: UndoManager;
  /** Label of each stack item, keyed by the id stored as the item's meta. */
  private readonly labels = new Map<number, string>();
  private nextItemId = 1;
  private depth = 0;
  /** Items pushed while the current group is open; `end` labels them. */
  private groupItems: number[] = [];
  /** Label for the next item pushed by a plain commit. */
  private nextLabel = "";
  /** While undoing or redoing: label the opposite stack's new item gets. */
  private carriedLabel: string | null = null;

  constructor(doc: LoroDoc, options: CollabHistoryOptions = {}) {
    this.manager = new UndoManager(doc, {
      // No merging by time: one commit is one step unless grouped.
      mergeInterval: 0,
      maxUndoSteps: Math.max(1, options.limit ?? DEFAULT_HISTORY_LIMIT),
      excludeOriginPrefixes: [NORMALIZE_ORIGIN, INIT_ORIGIN],
    });
    this.manager.setOnPush(() => {
      const id = this.nextItemId;
      this.nextItemId += 1;
      this.labels.set(id, this.carriedLabel ?? this.nextLabel);
      if (this.depth > 0) {
        this.groupItems.push(id);
      }
      return { value: id, cursors: [] };
    });
    this.manager.setOnPop((_isUndo, meta) => {
      if (typeof meta.value === "number") {
        this.labels.delete(meta.value);
      }
    });
  }

  get canUndo(): boolean {
    return this.depth === 0 && this.manager.canUndo();
  }

  get canRedo(): boolean {
    return this.depth === 0 && this.manager.canRedo();
  }

  get undoLabel(): string | null {
    return this.labelOf(this.manager.topUndoValue());
  }

  get redoLabel(): string | null {
    return this.labelOf(this.manager.topRedoValue());
  }

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  /**
   * Runs a commit of the user's own edit; the step it creates (outside a
   * group) gets `label`.
   */
  record(label: string, commit: () => void): void {
    this.nextLabel = label;
    try {
      commit();
    } finally {
      this.nextLabel = "";
    }
  }

  /** Opens a group. Nested calls are counted; only the outermost counts. */
  begin(): void {
    if (this.depth === 0) {
      this.groupItems = [];
      this.manager.groupStart();
    }
    this.depth += 1;
  }

  /**
   * Closes a group: everything committed since the outermost `begin()` is one
   * step named `label`. A group that committed nothing adds no step.
   */
  end(label: string): void {
    if (this.depth === 0) {
      return;
    }
    this.depth -= 1;
    if (this.depth > 0) {
      return;
    }
    this.manager.groupEnd();
    for (const id of this.groupItems) {
      this.labels.set(id, label);
    }
    this.groupItems = [];
  }

  /** Reverts this user's last step. Returns true when the document changed. */
  undo(): boolean {
    return this.step(true);
  }

  /** Re-applies the last undone step. Returns true when the document changed. */
  redo(): boolean {
    return this.step(false);
  }

  private step(undo: boolean): boolean {
    if (this.depth > 0) {
      return false;
    }
    this.carriedLabel = (undo ? this.undoLabel : this.redoLabel) ?? "";
    try {
      return undo ? this.manager.undo() : this.manager.redo();
    } finally {
      this.carriedLabel = null;
    }
  }

  private labelOf(value: unknown): string | null {
    if (this.depth > 0 || typeof value !== "number") {
      return null;
    }
    return this.labels.get(value) ?? null;
  }
}
