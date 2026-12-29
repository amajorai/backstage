// One project's shared document as the editor sees it: a valid `VideoEdit`
// that changes through `applyEdit(recipe, label)` (the store's own API),
// per-user undo, and imports from other peers. The network lives in
// `session.ts`; this class only produces and consumes Loro bytes.

import { decodeImportBlobMeta, LoroDoc, VersionVector } from "loro-crdt";
import {
  CollabHistory,
  type CollabHistoryOptions,
  LOCAL_ORIGIN,
} from "@/collab/history";
import { normalizeDoc } from "@/collab/normalize";
import { applyEditDiff, editToDoc, readDocMeta } from "@/collab/schema";
import { withSharedPaths } from "@/collab/shared-paths";
import { deepEqual } from "@/studio/lib/history";
import type { VideoEdit } from "@/studio/types";

/** Why the edit changed. */
export type EditChangeSource = "local" | "remote" | "undo" | "redo";

export type EditListener = (edit: VideoEdit, source: EditChangeSource) => void;

/**
 * Called after an import changed the document, with exactly the changes it
 * applied (which can include earlier updates that waited for this one) and
 * the `source` passed to `import`.
 */
export type ImportListener = (
  applied: Uint8Array,
  source: string | null
) => void;

/** Called when bytes that waited for the end of a drag cannot be imported. */
export type ImportErrorListener = (
  error: unknown,
  source: string | null
) => void;

export interface CollabDocumentOptions extends CollabHistoryOptions {
  /**
   * Loro peer id. Random by default; tests fix it so that ties between
   * concurrent writes resolve the same way on every run.
   */
  loroPeerId?: bigint | number;
  /**
   * For a viewer or commenter: the document only follows the others. Edits
   * and undo do nothing, and not even a validator's fix is written.
   */
  readOnly?: boolean;
}

/** An import that carries changes in the name of someone who did not make them. */
export class ForgedChangesError extends Error {
  constructor() {
    super("Changes made in another person's name were refused");
    this.name = "ForgedChangesError";
  }
}

const EMPTY_EDIT: VideoEdit = {
  frame: {} as VideoEdit["frame"],
  clips: [],
  zoom: {} as VideoEdit["zoom"],
  zooms: [],
  cursor: {} as VideoEdit["cursor"],
  camera: {} as VideoEdit["camera"],
  audio: {} as VideoEdit["audio"],
  captions: {} as VideoEdit["captions"],
};

export class CollabDocument {
  readonly doc: LoroDoc;
  readonly history: CollabHistory;
  readonly readOnly: boolean;
  private current: VideoEdit;
  private readonly listeners = new Set<EditListener>();
  private readonly importListeners = new Set<ImportListener>();
  private readonly importErrorListeners = new Set<ImportErrorListener>();
  /** Remote updates that arrived during a drag; imported at `end()`. */
  private deferred: { bytes: Uint8Array; source: string | null }[] = [];

  private constructor(doc: LoroDoc, options: CollabDocumentOptions) {
    this.doc = doc;
    this.readOnly = options.readOnly ?? false;
    this.history = new CollabHistory(doc, options);
    this.current = this.hasContent
      ? normalizeDoc(doc, this.readOnly).edit
      : EMPTY_EDIT;
  }

  /** The host's document, created from the project it opened. */
  static create(
    edit: VideoEdit,
    sourceDurationMs: number,
    options: CollabDocumentOptions = {}
  ): CollabDocument {
    const doc = new LoroDoc();
    if (options.loroPeerId !== undefined) {
      doc.setPeerId(options.loroPeerId);
    }
    // Before the first commit: guests receive the whole history.
    editToDoc(withSharedPaths(edit), { sourceDurationMs, doc });
    return new CollabDocument(doc, options);
  }

  /**
   * A guest's document. Empty until the host's snapshot arrives, or loaded
   * from bytes saved earlier (`snapshot()`) to rejoin or work offline.
   */
  static load(
    bytes: Uint8Array | null,
    options: CollabDocumentOptions = {}
  ): CollabDocument {
    const doc = new LoroDoc();
    if (options.loroPeerId !== undefined) {
      doc.setPeerId(options.loroPeerId);
    }
    if (bytes) {
      doc.import(bytes);
    }
    return new CollabDocument(doc, options);
  }

  /** The current edit, always valid (see `normalizeEdit`). */
  get edit(): VideoEdit {
    return this.current;
  }

  /** False for a guest that has not received the host's document yet. */
  get hasContent(): boolean {
    return readDocMeta(this.doc).schemaVersion > 0;
  }

  get sourceDurationMs(): number {
    return readDocMeta(this.doc).sourceDurationMs;
  }

  /** Called after every change of `edit`. Returns an unsubscribe function. */
  subscribe(listener: EditListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Applies a change made by this user, as the store's `applyEdit` does:
   * only the properties the recipe changed are written. Outside `begin()` /
   * `end()` it is one undo step named `label`.
   */
  applyEdit(recipe: (edit: VideoEdit) => VideoEdit, label: string): void {
    if (this.readOnly) {
      return;
    }
    const before = this.current;
    const after = withSharedPaths(recipe(before));
    if (deepEqual(before, after)) {
      return;
    }
    this.history.record(label, () => {
      applyEditDiff(this.doc, before, after);
      this.doc.commit({ origin: LOCAL_ORIGIN });
    });
    this.refresh("local");
  }

  /** Starts a drag: every change until `end` is one undo step. */
  begin(): void {
    this.history.begin();
  }

  /** Ends a drag and imports what other peers sent meanwhile. */
  end(label: string): void {
    this.history.end(label);
    if (!this.history.inTransaction && this.deferred.length > 0) {
      const updates = this.deferred;
      this.deferred = [];
      // One by one: in loro-crdt 1.18, `importBatch` empties the undo stack.
      for (const { bytes, source } of updates) {
        this.importDeferred(bytes, source);
      }
      this.refresh("remote");
    }
  }

  /** One bad update must not break the user's drag or the updates after it. */
  private importDeferred(bytes: Uint8Array, source: string | null): void {
    try {
      this.importNow(bytes, source);
    } catch (error) {
      for (const listener of this.importErrorListeners) {
        listener(error, source);
      }
    }
  }

  undo(): boolean {
    const changed = this.history.undo();
    if (changed) {
      this.refresh("undo");
    }
    return changed;
  }

  redo(): boolean {
    const changed = this.history.redo();
    if (changed) {
      this.refresh("redo");
    }
    return changed;
  }

  /**
   * Imports bytes from another peer (updates or a snapshot) and validates the
   * merged result. During a drag the import waits until `end()`, so the
   * object under the pointer does not jump and the drag stays one undo step.
   * Throws on bytes Loro cannot read. `source` (the sending peer) is passed
   * on to import listeners.
   */
  import(bytes: Uint8Array, source: string | null = null): void {
    if (this.history.inTransaction) {
      this.deferred.push({ bytes, source });
      return;
    }
    this.importNow(bytes, source);
    this.refresh("remote");
  }

  /** Subscribes to applied imports (the host relays them). */
  onImport(listener: ImportListener): () => void {
    this.importListeners.add(listener);
    return () => this.importListeners.delete(listener);
  }

  /** Subscribes to imports that failed after a drag. */
  onImportError(listener: ImportErrorListener): () => void {
    this.importErrorListeners.add(listener);
    return () => this.importErrorListeners.delete(listener);
  }

  private importNow(bytes: Uint8Array, source: string | null): void {
    const before = this.doc.oplogVersion();
    // Every change under this id is made here, so one that is not known here
    // is forged. It would land in this user's undo.
    if (this.hasNewChangesOf(this.docPeerId, bytes)) {
      throw new ForgedChangesError();
    }
    this.doc.import(bytes);
    if (this.importListeners.size === 0) {
      return;
    }
    // Updates whose dependencies are missing wait inside Loro and are not
    // in the version yet; they count as applied once they really are.
    if (before.compare(this.doc.oplogVersion()) === 0) {
      return;
    }
    const applied = this.doc.export({ mode: "update", from: before });
    for (const listener of this.importListeners) {
      listener(applied, source);
    }
  }

  /**
   * True when the bytes hold changes of a Loro peer id that this document
   * does not have yet. Throws on bytes Loro cannot read.
   */
  hasNewChangesOf(docPeerId: string, bytes: Uint8Array): boolean {
    const { partialEndVersionVector } = decodeImportBlobMeta(bytes, false);
    const id = docPeerId as `${number}`;
    const known = this.doc.oplogVersion().get(id) ?? 0;
    return (partialEndVersionVector.get(id) ?? 0) > known;
  }

  /** The Loro peer id this document writes under. */
  get docPeerId(): string {
    return this.doc.peerIdStr;
  }

  /** Encoded version vector of everything this document has seen. */
  version(): Uint8Array {
    return this.doc.oplogVersion().encode();
  }

  /** True for bytes that are an encoded version vector. */
  static isVersion(version: Uint8Array): boolean {
    try {
      VersionVector.decode(version);
      return true;
    } catch {
      return false;
    }
  }

  /** True when the encoded version is empty (a document with no history). */
  static isEmptyVersion(version: Uint8Array): boolean {
    return VersionVector.decode(version).length() === 0;
  }

  /**
   * The changes a peer at `version` is missing, or the full snapshot when
   * `version` is null.
   */
  exportSince(version: Uint8Array | null): Uint8Array {
    if (version === null) {
      return this.snapshot();
    }
    return this.doc.export({
      mode: "update",
      from: VersionVector.decode(version),
    });
  }

  /** Full snapshot, to save next to `project.json` (P1). */
  snapshot(): Uint8Array {
    return this.doc.export({ mode: "snapshot" });
  }

  /** Bytes of every commit made in this document (edits, undo, fixes). */
  onLocalUpdate(handler: (bytes: Uint8Array) => void): () => void {
    return this.doc.subscribeLocalUpdates(handler);
  }

  /** Re-reads and validates the document; notifies when the edit changed. */
  private refresh(source: EditChangeSource): void {
    if (!this.hasContent) {
      return;
    }
    const { edit } = normalizeDoc(this.doc, this.readOnly);
    if (deepEqual(edit, this.current)) {
      return;
    }
    this.current = edit;
    for (const listener of this.listeners) {
      listener(edit, source);
    }
  }
}
