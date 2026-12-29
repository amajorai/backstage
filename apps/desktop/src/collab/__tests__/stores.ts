// Test support: video editor stores (the real store API) joined in one
// collaboration session on an in-memory network, a seeded random editor that
// drives them like a user would, and the checks that every store ended up with
// the same valid project.

import {
  DURATION_MS,
  invariantErrors,
  sampleEdit,
} from "@/collab/__tests__/fixtures";
import { COLORS } from "@/collab/__tests__/peers";
import { ManualClock } from "@/collab/clock";
import { InMemoryNetwork } from "@/collab/memory-transport";
import { normalizeEdit } from "@/collab/normalize";
import type { PeerAccess } from "@/collab/transport";
import {
  startVideoEditorCollab,
  type VideoEditorCollab,
} from "@/collab/video-editor-collab";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { deepEqual } from "@/studio/lib/history";
import { outputDuration } from "@/studio/lib/timeline";
import {
  createVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  type CaptionSettings,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
} from "@/studio/types";

export const COLLAB_ON = { VITE_BACKSTAGE_COLLAB: "1" } as const;

export const makeProject = (): RecordingProject => ({
  schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
  id: "p1",
  name: "Shared",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: DURATION_MS,
      offsetMs: 0,
    },
  },
  edit: sampleEdit(),
});

export const makeStore = (): VideoEditorStore =>
  createVideoEditorStore({
    projectDir: "/rec/p1",
    project: makeProject(),
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: (_dir, project) => Promise.resolve(project),
    // Long enough that no autosave runs inside a synchronous test.
    autosaveDelayMs: 3_600_000,
  });

export interface StorePeer {
  id: string;
  store: VideoEditorStore;
  collab: VideoEditorCollab;
}

/**
 * A host and guests, each a video editor store, on one network. `access` says
 * what a guest may do, by its id; an editor when it is not named.
 */
export const createStoreSession = (
  guestCount: number,
  seed = 7,
  access: Readonly<Record<string, PeerAccess>> = {}
) => {
  const clock = new ManualClock();
  const network = new InMemoryNetwork(clock, {
    latencyMs: 20,
    jitterMs: 40,
    seed,
  });
  for (const [id, granted] of Object.entries(access)) {
    network.setAccess(id, granted);
  }
  const makePeer = (index: number): StorePeer => {
    const id = index === 0 ? "host" : `guest-${index}`;
    const store = makeStore();
    const collab = startVideoEditorCollab(store, {
      transport: network.createTransport(id),
      role: index === 0 ? "host" : "guest",
      hostPeerId: "host",
      user: { name: id, color: COLORS[index % COLORS.length] },
      clock,
      loroPeerId: index + 1,
      env: COLLAB_ON,
    });
    return { id, store, collab };
  };
  const host = makePeer(0);
  const guests: StorePeer[] = [];
  for (let i = 1; i <= guestCount; i++) {
    const guest = makePeer(i);
    network.connect("host", guest.id);
    guests.push(guest);
  }
  clock.runAll();
  return { clock, network, host, guests, all: [host, ...guests] };
};

/** Empty when every store shows the same, valid project. */
export const storeConvergenceProblems = (peers: StorePeer[]): string[] => {
  const [first, ...rest] = peers;
  const edit = first.store.getState().edit;
  const problems: string[] = [];
  for (const peer of peers) {
    const own = peer.store.getState().edit;
    if (peer !== first && !deepEqual(own, edit)) {
      problems.push(`${peer.id} shows another edit than ${first.id}`);
    }
    if (!deepEqual(own, peer.collab.document.edit)) {
      problems.push(`${peer.id}'s store is behind its shared document`);
    }
    if (!deepEqual(sanitizeCaptionSettings(own.captions), own.captions)) {
      problems.push(`${peer.id} has caption settings outside the limits`);
    }
    if (peer.store.getState().playheadMs > outputDuration(own.clips)) {
      problems.push(`${peer.id}'s playhead is past the end`);
    }
  }
  problems.push(...invariantErrors(edit, DURATION_MS));
  if (!deepEqual(normalizeEdit(edit, DURATION_MS), edit)) {
    problems.push("the edit is not normalized");
  }
  for (const peer of rest) {
    if (
      peer.store.getState().project.name !== first.store.getState().project.name
    ) {
      problems.push(`${peer.id} renamed the project`);
    }
  }
  return problems;
};

/** Park-Miller, seeded, so a failing sequence can be replayed. */
export const createRandom = (seed: number) => {
  let state = seed % 2_147_483_647 || 1;
  const next = (): number => {
    state = (state * 48_271) % 2_147_483_647;
    return (state - 1) / 2_147_483_646;
  };
  return {
    next,
    int: (max: number): number => Math.floor(next() * max),
    pick: <T>(items: readonly T[]): T =>
      items[Math.floor(next() * items.length)],
    range: (min: number, max: number): number => min + next() * (max - min),
  };
};

export type Random = ReturnType<typeof createRandom>;

/**
 * Caption values a careless or older peer might write, in and out of range
 * (an unknown position too), unlike the editor's own `updateCaptions`.
 */
const wildCaptions = (random: Random): CaptionSettings =>
  ({
    enabled: random.next() < 0.5,
    size: random.range(-0.2, 0.6),
    maxWordsPerLine: random.range(-4, 40),
    position: random.pick(["top", "middle", "bottom", "sideways"]),
  }) as unknown as CaptionSettings;

/**
 * One random user action through the store's API (the same calls the UI
 * makes). Returns its name, for the failure message of a test.
 */
export const randomAction = (
  store: VideoEditorStore,
  random: Random
): string => {
  const state = store.getState();
  const { clips, zooms } = state.edit;
  const clip = clips.length > 0 ? random.pick(clips) : null;
  const zoom = zooms.length > 0 ? random.pick(zooms) : null;
  const duration = outputDuration(clips);
  const action = random.int(13);
  switch (action) {
    case 0:
      state.setPlayhead(random.range(0, duration));
      state.splitAtPlayhead();
      return "split";
    case 1:
      if (clip) {
        state.removeClip(clip.id);
      }
      return "remove clip";
    case 2:
      if (clip) {
        state.trimClipStart(
          clip.id,
          clip.sourceStart + random.range(-3000, 3000)
        );
      }
      return "trim start";
    case 3:
      if (clip) {
        state.trimClipEnd(clip.id, clip.sourceEnd + random.range(-3000, 3000));
      }
      return "trim end";
    case 4:
      if (clip) {
        state.setClipSpeed(clip.id, random.pick([0.5, 1, 1.5, 2, 4]));
      }
      return "speed";
    case 5:
      state.setPlayhead(random.range(0, duration));
      state.addZoomAtPlayhead();
      return "add zoom";
    case 6:
      if (zoom) {
        state.updateZoom(zoom.id, { scale: random.range(1.2, 3) });
      }
      return "zoom scale";
    case 7:
      if (zoom) {
        // A drag: one undo step for several updates.
        const shift = random.range(-4000, 4000);
        state.begin();
        state.setZoomRange(
          zoom.id,
          "move",
          zoom.start + shift / 2,
          zoom.end + shift / 2
        );
        state.setZoomRange(
          zoom.id,
          "move",
          zoom.start + shift,
          zoom.end + shift
        );
        state.end("Move zoom");
      }
      return "drag zoom";
    case 8:
      if (zoom) {
        state.removeZoom(zoom.id);
      }
      return "remove zoom";
    case 9:
      state.updateFrame({
        padding: random.range(0, 0.4),
        radius: random.range(0, 0.5),
      });
      return "frame";
    case 10:
      state.applyEdit(
        (edit) => ({
          ...edit,
          captions: { ...edit.captions, ...wildCaptions(random) },
        }),
        "Change captions"
      );
      return "captions";
    case 11:
      state.undo();
      return "undo";
    default:
      state.redo();
      return "redo";
  }
};
