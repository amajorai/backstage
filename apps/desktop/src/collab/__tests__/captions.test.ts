import { describe, expect, test } from "bun:test";
import { DURATION_MS, sampleEdit } from "@/collab/__tests__/fixtures";
import { convergenceProblems, createSession } from "@/collab/__tests__/peers";
import { CollabDocument } from "@/collab/document";
import { normalizeDoc } from "@/collab/normalize";
import { docToEdit, editToDoc } from "@/collab/schema";
import {
  type CaptionSettings,
  DEFAULT_CAPTION_SETTINGS,
  type VideoEdit,
} from "@/studio/types";

const withCaptions =
  (patch: Partial<CaptionSettings>) =>
  (edit: VideoEdit): VideoEdit => ({
    ...edit,
    captions: { ...edit.captions, ...patch },
  });

/** A project edit as an app from before captions wrote it. */
const editWithoutCaptions = (): VideoEdit => {
  const { captions: _captions, ...rest } = sampleEdit();
  return rest as VideoEdit;
};

describe("caption settings in the shared document", () => {
  test("two peers change different caption fields and both changes survive", () => {
    const { clock, host, guests } = createSession(1);
    const [alice] = guests;

    // Both before any message is delivered.
    host.doc.applyEdit(withCaptions({ size: 0.08 }), "Caption size");
    alice.doc.applyEdit(
      withCaptions({ enabled: true, position: "top" }),
      "Caption position"
    );
    clock.runAll();

    expect(convergenceProblems([host, alice])).toEqual([]);
    expect(alice.doc.edit.captions).toEqual({
      ...DEFAULT_CAPTION_SETTINGS,
      enabled: true,
      position: "top",
      size: 0.08,
    });
  });

  test("the same caption field changed twice ends with one value everywhere", () => {
    const { clock, host, guests } = createSession(2);
    const [alice, bob] = guests;

    alice.doc.applyEdit(withCaptions({ maxWordsPerLine: 3 }), "Words");
    bob.doc.applyEdit(withCaptions({ maxWordsPerLine: 9 }), "Words");
    clock.runAll();

    expect(convergenceProblems([host, alice, bob])).toEqual([]);
    expect([3, 9]).toContain(host.doc.edit.captions.maxWordsPerLine);
  });

  test("a document written before captions existed reads the defaults", () => {
    const old = editToDoc(editWithoutCaptions(), {
      sourceDurationMs: DURATION_MS,
    });
    expect(docToEdit(old).captions).toBeUndefined();

    const opened = CollabDocument.load(old.export({ mode: "snapshot" }));
    expect(opened.edit.captions).toEqual(DEFAULT_CAPTION_SETTINGS);
    // The defaults are written into the document as a validator fix, so
    // every peer reads the same settings, and the fix is not an undo step.
    expect(docToEdit(opened.doc).captions).toEqual(DEFAULT_CAPTION_SETTINGS);
    expect(opened.history.canUndo).toBe(false);
    expect(normalizeDoc(opened.doc).fixed).toBe(false);

    // A caption change on top of it is an ordinary, undoable edit.
    opened.applyEdit(withCaptions({ enabled: true }), "Captions on");
    expect(opened.edit.captions.enabled).toBe(true);
    opened.undo();
    expect(opened.edit.captions).toEqual(DEFAULT_CAPTION_SETTINGS);
  });

  test("caption values out of range from a peer are brought back into range on every peer", () => {
    const { clock, host, guests } = createSession(1);
    const [alice] = guests;

    alice.doc.applyEdit(
      withCaptions({
        size: 3,
        maxWordsPerLine: 0.4,
        position: "left" as CaptionSettings["position"],
      }),
      "Damaged"
    );
    clock.runAll();

    expect(convergenceProblems([host, alice])).toEqual([]);
    expect(host.doc.edit.captions).toEqual({
      ...DEFAULT_CAPTION_SETTINGS,
      size: 0.12,
      maxWordsPerLine: 1,
    });
  });

  test("undo reverts only your own caption change", () => {
    const { clock, host, guests } = createSession(2);
    const [alice, bob] = guests;

    alice.doc.applyEdit(withCaptions({ size: 0.1 }), "Caption size");
    bob.doc.applyEdit(withCaptions({ position: "middle" }), "Caption position");
    clock.runAll();
    expect(alice.doc.history.undoLabel).toBe("Caption size");

    expect(alice.doc.undo()).toBe(true);
    clock.runAll();

    expect(convergenceProblems([host, alice, bob])).toEqual([]);
    expect(host.doc.edit.captions.size).toBe(DEFAULT_CAPTION_SETTINGS.size);
    expect(host.doc.edit.captions.position).toBe("middle");
    expect(bob.doc.history.undoLabel).toBe("Caption position");
    expect(alice.doc.history.redoLabel).toBe("Caption size");
  });
});
