// Dev builds only (see `studio/components/collab-demo-entry.ts`): two video
// editors of the open recording, joined by one in-memory network, so edits
// and playheads can be watched moving from one to the other without any real
// network. Both editors work on a copy in memory: nothing is ever saved.

import { type Clock, systemClock } from "@/collab/clock";
import type { CollabEnv } from "@/collab/feature";
import { InMemoryNetwork } from "@/collab/memory-transport";
import { PEER_COLORS } from "@/collab/peer-display";
import type { PeerIdentity } from "@/collab/protocol";
import {
  startVideoEditorCollab,
  type VideoEditorCollab,
} from "@/collab/video-editor-collab";
import {
  createVideoEditorStore,
  type VideoEditorState,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";

export const DEMO_HOST_PEER_ID = "demo-host";
export const DEMO_GUEST_PEER_ID = "demo-guest";
/** One-way delay of the demo network, so syncing is visible but quick. */
export const DEMO_LATENCY_MS = 60;
export const DEMO_JITTER_MS = 30;

export const DEMO_USERS: readonly [PeerIdentity, PeerIdentity] = [
  { name: "Ada Host", color: PEER_COLORS[0] },
  { name: "Grace Guest", color: PEER_COLORS[1] },
];

export interface CollabDemoPane {
  store: VideoEditorStore;
  collab: VideoEditorCollab;
  user: PeerIdentity;
}

export interface CollabDemoSession {
  readonly panes: readonly [CollabDemoPane, CollabDemoPane];
  readonly network: InMemoryNetwork;
  /** Ends both sessions and stops both editors. Safe to call twice. */
  stop: () => void;
}

export interface CollabDemoOptions {
  clock?: Clock;
  /** Environment of the feature switch; the app's own by default. */
  env?: CollabEnv;
  latencyMs?: number;
  jitterMs?: number;
}

/** Keeps the project in memory: the demo never writes to the project folder. */
const keepInMemory = (
  _projectDir: string,
  project: VideoEditorState["project"]
) => Promise.resolve(project);

/**
 * Starts the demo from the editor state `source`: a host editor with the
 * current edit and a guest that receives it over the network. Throws
 * `CollabUnavailableError` when the feature switch is off.
 */
export const startCollabDemo = (
  source: VideoEditorState,
  options: CollabDemoOptions = {}
): CollabDemoSession => {
  const clock = options.clock ?? systemClock;
  const network = new InMemoryNetwork(clock, {
    latencyMs: options.latencyMs ?? DEMO_LATENCY_MS,
    jitterMs: options.jitterMs ?? DEMO_JITTER_MS,
  });
  const createEditor = () =>
    createVideoEditorStore({
      projectDir: source.projectDir,
      project: { ...source.project, edit: source.edit },
      cursorTrack: source.cursorTrack,
      media: source.media,
      saveFn: keepInMemory,
    });

  const host = createEditor();
  const guest = createEditor();
  const hostCollab = startVideoEditorCollab(host, {
    transport: network.createTransport(DEMO_HOST_PEER_ID),
    role: "host",
    user: DEMO_USERS[0],
    clock,
    env: options.env,
  });
  const guestCollab = startVideoEditorCollab(guest, {
    transport: network.createTransport(DEMO_GUEST_PEER_ID),
    role: "guest",
    hostPeerId: DEMO_HOST_PEER_ID,
    user: DEMO_USERS[1],
    clock,
    env: options.env,
  });
  network.connect(DEMO_HOST_PEER_ID, DEMO_GUEST_PEER_ID);

  const panes = [
    { store: host, collab: hostCollab, user: DEMO_USERS[0] },
    { store: guest, collab: guestCollab, user: DEMO_USERS[1] },
  ] as const;
  let stopped = false;
  return {
    panes,
    network,
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      for (const pane of panes) {
        pane.collab.stop();
        pane.store.getState().setPlaying(false);
        pane.store
          .getState()
          .dispose()
          .catch(() => undefined);
      }
    },
  };
};
