import { describe, expect, test } from "bun:test";
import {
  createRandom,
  createStoreSession,
  randomAction,
  type StorePeer,
  storeConvergenceProblems,
} from "@/collab/__tests__/stores";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
const STEPS = 60;

/**
 * Every peer makes random edits through its store while messages are in
 * flight; now and then time moves a little (some messages arrive, others
 * overtake them) and a guest drops off the network and comes back later.
 * Returns the actions taken, for the failure message.
 */
const runRandomSession = (guestCount: number, seed: number) => {
  const session = createStoreSession(guestCount, seed);
  const { clock, network, all, guests } = session;
  const random = createRandom(seed);
  const offline = new Set<StorePeer>();
  const log: string[] = [];
  for (let step = 0; step < STEPS; step++) {
    const peer = random.pick(all);
    log.push(`${peer.id}: ${randomAction(peer.store, random)}`);
    const roll = random.next();
    if (roll < 0.3) {
      clock.advance(random.int(80));
    } else if (roll < 0.36) {
      const guest = random.pick(guests);
      if (offline.has(guest)) {
        network.connect("host", guest.id);
        offline.delete(guest);
        log.push(`${guest.id} back online`);
      } else {
        network.disconnect("host", guest.id);
        offline.add(guest);
        log.push(`${guest.id} offline`);
      }
    }
  }
  for (const guest of offline) {
    network.connect("host", guest.id);
  }
  clock.runAll();
  return { ...session, log };
};

describe("video editor stores in one session", () => {
  for (const guestCount of [1, 2]) {
    for (const seed of SEEDS) {
      test(`${guestCount + 1} peers, random edits (seed ${seed}) end with one valid project`, () => {
        const { all, log } = runRandomSession(guestCount, seed);
        const problems = storeConvergenceProblems(all);
        expect({ problems, log: problems.length > 0 ? log : [] }).toEqual({
          problems: [],
          log: [],
        });
      });
    }
  }

  test("caption settings out of range from one peer are within the limits on every peer", () => {
    const { clock, host, guests, all } = createStoreSession(2);
    guests[0].store.getState().applyEdit(
      (edit) => ({
        ...edit,
        captions: { ...edit.captions, size: 9, maxWordsPerLine: -3.7 },
      }),
      "Change captions"
    );
    host.store
      .getState()
      .applyEdit(
        (edit) => ({ ...edit, captions: { ...edit.captions, enabled: true } }),
        "Captions on"
      );
    clock.runAll();

    expect(storeConvergenceProblems(all)).toEqual([]);
    for (const peer of all) {
      const { captions } = peer.store.getState().edit;
      expect(captions).toEqual(sanitizeCaptionSettings(captions));
      expect(captions.enabled).toBe(true);
    }
  });

  test("undo takes back only this user's own edit, on every peer", () => {
    const { clock, host, guests, all } = createStoreSession(1);
    const [guest] = guests;

    host.store.getState().trimClipEnd("clip-a", 15_000);
    guest.store.getState().updateZoom("zoom-1", { scale: 3 }, "Zoom scale");
    clock.runAll();

    // A remote edit is not an undo step of the peer that received it.
    expect(host.store.getState().undoLabel).toBe("Trim clip");
    expect(guest.store.getState().undoLabel).toBe("Zoom scale");

    guest.store.getState().undo();
    clock.runAll();

    for (const peer of all) {
      const { clips, zooms } = peer.store.getState().edit;
      expect(clips.find((clip) => clip.id === "clip-a")?.sourceEnd).toBe(
        15_000
      );
      expect(zooms.find((zoom) => zoom.id === "zoom-1")?.scale).toBe(2);
    }
    expect(guest.store.getState().canUndo).toBe(false);
    expect(guest.store.getState().canRedo).toBe(true);
    expect(host.store.getState().canUndo).toBe(true);
    expect(host.store.getState().canRedo).toBe(false);

    host.store.getState().undo();
    clock.runAll();
    for (const peer of all) {
      const clip = peer.store
        .getState()
        .edit.clips.find((c) => c.id === "clip-a");
      expect(clip?.sourceEnd).toBe(20_000);
    }
    expect(storeConvergenceProblems(all)).toEqual([]);
  });

  test("an edit received from another peer leaves the receiver nothing to undo", () => {
    const { clock, host, guests } = createStoreSession(1);
    host.store.getState().updateFrame({ padding: 0.2 }, "Padding");
    clock.runAll();

    const guest = guests[0].store.getState();
    expect(guest.edit.frame.padding).toBe(0.2);
    expect(guest.canUndo).toBe(false);
    guest.undo();
    clock.runAll();
    expect(host.store.getState().edit.frame.padding).toBe(0.2);
  });

  test("each peer sees the others' playheads, and they never enter the project", () => {
    const { clock, host, guests } = createStoreSession(2);
    host.store.getState().setPlayhead(4321);
    guests[0].store.getState().setPlayhead(1234);
    clock.runAll();

    const view = guests[1].store.getState().collab;
    const playheads = Object.fromEntries(
      (view?.peers ?? []).map((peer) => [
        peer.peerId,
        peer.presence?.playheadMs,
      ])
    );
    expect(playheads).toEqual({ host: 4321, "guest-1": 1234 });
    expect(view?.self).toEqual({
      peerId: "guest-2",
      user: { name: "guest-2", color: expect.any(String) },
    });
    expect(JSON.stringify(host.store.getState().edit)).not.toContain("4321");
  });

  test("leaving the session returns the store to solo editing with the shared result", () => {
    const { clock, host, guests } = createStoreSession(1);
    guests[0].store.getState().removeZoom("zoom-1");
    clock.runAll();

    host.collab.stop();
    const state = host.store.getState();
    expect(state.collab).toBeNull();
    expect(state.edit.zooms).toEqual([]);
    expect(state.canUndo).toBe(false);
    state.updateFrame({ radius: 0.3 }, "Radius");
    expect(host.store.getState().canUndo).toBe(true);
  });
});
