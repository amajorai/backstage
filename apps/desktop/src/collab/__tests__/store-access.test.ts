import { describe, expect, test } from "bun:test";
import { LoroDoc } from "loro-crdt";
import { sampleEdit } from "@/collab/__tests__/fixtures";
import {
  createRandom,
  createStoreSession,
  randomAction,
  storeConvergenceProblems,
} from "@/collab/__tests__/stores";

describe("a viewer's or commenter's editor", () => {
  test("refuses every edit, writes nothing and offers no undo", () => {
    for (const access of ["viewer", "commenter"] as const) {
      const { clock, network, host, guests } = createStoreSession(1, 7, {
        "guest-1": access,
      });
      const [viewer] = guests;
      const version = viewer.collab.document.version();
      const sent = network.sentCount;
      const random = createRandom(11);
      for (let i = 0; i < 60; i++) {
        randomAction(viewer.store, random);
      }
      const state = viewer.store.getState();
      state.begin();
      state.updateFrame({ padding: 0.3 }, "Padding");
      state.end("Padding");

      expect(viewer.collab.session.access).toBe(access);
      expect(viewer.store.getState().edit).toEqual(sampleEdit());
      expect(viewer.store.getState().canUndo).toBe(false);
      expect(viewer.collab.document.version()).toEqual(version);
      clock.runAll();
      expect(host.store.getState().edit).toEqual(sampleEdit());
      // Only presence went out: the playhead moved, the project did not.
      expect(network.sentCount - sent).toBeLessThanOrEqual(2);
    }
  });

  test("still follows what the editors do", () => {
    const { clock, host, guests, all } = createStoreSession(2, 7, {
      "guest-2": "viewer",
    });
    const [editor, viewer] = guests;
    const random = createRandom(5);
    for (let i = 0; i < 80; i++) {
      randomAction(random.pick([host, editor]).store, random);
      randomAction(viewer.store, random);
      clock.advance(random.int(60));
    }
    clock.runAll();
    expect(storeConvergenceProblems(all)).toEqual([]);
    expect(viewer.store.getState().edit).toEqual(host.store.getState().edit);
  });

  test("does not write the validator's fixes into the project", () => {
    const { clock, host, guests } = createStoreSession(1, 7, {
      "guest-1": "viewer",
    });
    const viewer = guests[0].collab.document;
    host.store.getState().trimClipEnd("clip-a", 15_000);
    clock.runAll();
    // Only the host has ever written here.
    const authors = [...viewer.doc.oplogVersion().toJSON().keys()];
    expect(authors).toEqual(["1"]);
  });
});

describe("what a session shares", () => {
  test("where a file came from on someone's disk stays there", () => {
    const { clock, host, guests } = createStoreSession(1);
    host.store.getState().applyEdit(
      (edit) => ({
        ...edit,
        media: [
          {
            id: "m1",
            kind: "video",
            name: "Intro.mp4",
            path: "media/m1.mp4",
            durationMs: 1000,
            originalPath: "/Users/someone/Private/Intro.mp4",
            importedAt: "2026-12-01T10:00:00.000Z",
          },
        ],
      }),
      "Import"
    );
    clock.runAll();
    expect(guests[0].store.getState().edit.media?.[0].path).toBe(
      "media/m1.mp4"
    );
    const received = new LoroDoc();
    received.import(guests[0].collab.document.snapshot());
    expect(JSON.stringify(received.toJSON())).not.toContain("Private");
  });

  test("the folder of the project is not in the shared document", () => {
    const { host } = createStoreSession(0);
    const document = host.collab.document.doc.toJSON();
    expect(JSON.stringify(document)).not.toContain("/rec/p1");
  });
});
