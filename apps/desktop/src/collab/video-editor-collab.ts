// Joins one video editor store to a collaboration session.
//
// While the session runs, the store edits the shared document instead of its
// solo history (`createSharedEditEngine`): every edit goes through Loro,
// remote edits show up live, undo is per user. Presence (playhead,
// selection, pointer) goes out through the session, at most about 15 times a
// second, and comes back into `store.collab`; it is never part of the edit,
// so it never reaches project.json.
//
// Only this module and the session load `loro-crdt`. The store imports types
// from `collab/` and nothing else, so solo editing never loads it.

import type { Clock } from "@/collab/clock";
import { CollabDocument, type CollabDocumentOptions } from "@/collab/document";
import {
  type CollabEnv,
  CollabUnavailableError,
  canStartCollab,
} from "@/collab/feature";
import type {
  PeerIdentity,
  PresenceState,
  SessionRole,
} from "@/collab/protocol";
import { CollabSession } from "@/collab/session";
import { createSharedEditEngine } from "@/collab/shared-edit-engine";
import type { Transport } from "@/collab/transport";
import type {
  EditorCollabView,
  VideoEditorState,
  VideoEditorStore,
} from "@/studio/stores/video-editor-store";

export interface VideoEditorCollabOptions {
  transport: Transport;
  role: SessionRole;
  user: PeerIdentity;
  /** Guests: the host's peer id (from the invite ticket). */
  hostPeerId?: string;
  /**
   * Guests: a snapshot saved earlier (`handle.document.snapshot()`), to
   * rejoin with offline edits. Hosts always start from the open project, and
   * viewers and commenters have no edits of their own.
   */
  savedSnapshot?: Uint8Array | null;
  clock?: Clock;
  presenceIntervalMs?: number;
  /** Fixed Loro peer id (tests); random by default. */
  loroPeerId?: CollabDocumentOptions["loroPeerId"];
  /** Environment of the feature switch; the app's own by default. */
  env?: CollabEnv;
}

export interface VideoEditorCollab {
  readonly session: CollabSession;
  readonly document: CollabDocument;
  /** The pointer over the timeline or preview (normalized), or null. */
  setPointer: (cursor: PresenceState["cursor"]) => void;
  /** Leaves the session. The store goes back to solo editing. */
  stop: () => void;
}

const presenceOf = (
  state: VideoEditorState,
  cursor: PresenceState["cursor"]
): PresenceState => ({
  playheadMs: state.playheadMs,
  // The presence message knows clips and zooms only; the selection of a
  // title or a clip's sound is not shared (older peers would not know it).
  selection:
    state.selection?.kind === "clip" || state.selection?.kind === "zoom"
      ? { kind: state.selection.kind, id: state.selection.id }
      : null,
  cursor,
});

/**
 * The document of a guest. One that may not edit gets a read-only document,
 * so its editor refuses the change instead of showing something the host
 * will never accept. The host enforces the same rule on its side.
 */
const guestDocument = (
  { transport, savedSnapshot }: VideoEditorCollabOptions,
  documentOptions: CollabDocumentOptions
): CollabDocument =>
  transport.accessOf(transport.localPeerId) === "editor"
    ? CollabDocument.load(savedSnapshot ?? null, documentOptions)
    : CollabDocument.load(null, { ...documentOptions, readOnly: true });

/**
 * Starts a session for `store`. Throws `CollabUnavailableError` when the
 * feature switch is off or the license does not allow it.
 */
export const startVideoEditorCollab = (
  store: VideoEditorStore,
  options: VideoEditorCollabOptions
): VideoEditorCollab => {
  if (!canStartCollab(options.env)) {
    throw new CollabUnavailableError();
  }
  const documentOptions: CollabDocumentOptions =
    options.loroPeerId === undefined ? {} : { loroPeerId: options.loroPeerId };
  const initial = store.getState();
  const document =
    options.role === "host"
      ? CollabDocument.create(
          initial.edit,
          initial.project.sources.display.durationMs,
          documentOptions
        )
      : guestDocument(options, documentOptions);
  const session = new CollabSession({
    document,
    transport: options.transport,
    role: options.role,
    user: options.user,
    hostPeerId: options.hostPeerId,
    clock: options.clock,
    presenceIntervalMs: options.presenceIntervalMs,
  });

  const view = (): EditorCollabView => ({
    role: options.role,
    status: session.status,
    self: { peerId: session.peerId, user: options.user },
    peers: session.peers,
    error: session.error?.message ?? null,
  });

  store
    .getState()
    .setEditEngine(createSharedEditEngine(document, initial.edit));
  const unsubscribeSession = session.subscribe(() => {
    store.getState().setCollabView(view());
  });

  let cursor: PresenceState["cursor"] = null;
  const unsubscribeStore = store.subscribe((state, previous) => {
    if (
      state.playheadMs !== previous.playheadMs ||
      state.selection !== previous.selection
    ) {
      session.setPresence(presenceOf(state, cursor));
    }
  });

  session.start();
  session.setPresence(presenceOf(store.getState(), cursor));
  store.getState().setCollabView(view());

  let stopped = false;
  return {
    session,
    document,
    setPointer: (next) => {
      cursor = next;
      session.setPresence(presenceOf(store.getState(), cursor));
    },
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      unsubscribeStore();
      unsubscribeSession();
      session.close();
      store.getState().setEditEngine(null);
      store.getState().setCollabView(null);
    },
  };
};
