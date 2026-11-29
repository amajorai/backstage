import { describe, expect, test } from "bun:test";
import { LoroDoc } from "loro-crdt";
import { DURATION_MS, sampleEdit } from "@/collab/__tests__/fixtures";
import { keyBetween, keysBetween } from "@/collab/fractional-index";
import { applyEditDiff, docToEdit, editToDoc } from "@/collab/schema";
import { splitAtOutput, trimClipEnd } from "@/studio/lib/timeline";
import type { VideoEdit } from "@/studio/types";

/** Every property write since `from`, as "container key" strings. */
const writesSince = (
  doc: LoroDoc,
  from: ReturnType<LoroDoc["oplogVersion"]>
): string[] => {
  const json = doc.exportJsonUpdates(from, doc.oplogVersion());
  const writes: string[] = [];
  for (const change of json.changes) {
    for (const op of change.ops) {
      const content = op.content as { type: string; key?: string };
      writes.push(`${content.type} ${content.key ?? ""}`.trim());
    }
  }
  return writes.sort();
};

describe("editToDoc / docToEdit", () => {
  test("round-trips an edit exactly, including optional and unknown fields", () => {
    const edit = sampleEdit();
    edit.camera = { ...edit.camera, position: { x: 0.2, y: 0.8 } };
    edit.zooms.push({
      id: "zoom-2",
      start: 8000,
      end: 9000,
      scale: 3,
      focus: { mode: "fixed", x: 0.25, y: 0.75 },
      origin: "manual",
      easeInMs: 100,
    });
    // A key from a newer app must survive the trip.
    const withExtra = { ...edit, captions: { enabled: true } } as VideoEdit;

    const doc = editToDoc(withExtra, { sourceDurationMs: DURATION_MS });
    expect(docToEdit(doc)).toEqual(withExtra);

    // And survives a snapshot to another peer.
    const copy = new LoroDoc();
    copy.import(doc.export({ mode: "snapshot" }));
    expect(docToEdit(copy)).toEqual(withExtra);
  });

  test("keeps list order, even when it is not source order", () => {
    const edit = sampleEdit();
    edit.zooms = [
      { ...edit.zooms[0], id: "z-late", start: 9000, end: 9500 },
      { ...edit.zooms[0], id: "z-early", start: 1000, end: 1500 },
    ];
    const doc = editToDoc(edit, { sourceDurationMs: DURATION_MS });
    expect(docToEdit(doc).zooms.map((zoom) => zoom.id)).toEqual([
      "z-late",
      "z-early",
    ]);
  });
});

describe("applyEditDiff", () => {
  test("writes only the properties that changed", () => {
    const before = sampleEdit();
    const doc = editToDoc(before, { sourceDurationMs: DURATION_MS });
    const version = doc.oplogVersion();

    const after: VideoEdit = {
      ...before,
      frame: { ...before.frame, padding: 0.1 },
      clips: trimClipEnd(before.clips, "clip-b", 50_000, DURATION_MS),
    };
    applyEditDiff(doc, before, after);
    doc.commit();

    expect(writesSince(doc, version)).toEqual([
      "insert padding",
      "insert sourceEnd",
    ]);
    expect(docToEdit(doc)).toEqual(after);
  });

  test("a split writes the trimmed end and one new clip, nothing else", () => {
    const before = sampleEdit();
    const doc = editToDoc(before, { sourceDurationMs: DURATION_MS });
    const version = doc.oplogVersion();
    const after: VideoEdit = {
      ...before,
      clips: splitAtOutput(before.clips, 30_000, () => "clip-c"),
    };
    applyEditDiff(doc, before, after);
    doc.commit();

    // clip-b's end, then the new clip map and its order key + 3 properties.
    const writes = writesSince(doc, version);
    expect(writes.filter((write) => write.endsWith("sourceEnd"))).toHaveLength(
      2
    );
    expect(writes).toContain("insert _order");
    expect(writes).toHaveLength(6);
    expect(docToEdit(doc)).toEqual(after);
  });

  test("changing the background type replaces it instead of mixing fields", () => {
    const before = sampleEdit();
    const doc = editToDoc(before, { sourceDurationMs: DURATION_MS });
    const after: VideoEdit = {
      ...before,
      frame: {
        ...before.frame,
        background: { type: "color", color: "#ffffff" },
      },
    };
    applyEditDiff(doc, before, after);
    doc.commit();
    expect(docToEdit(doc).frame.background).toEqual({
      type: "color",
      color: "#ffffff",
    });
  });

  test("removing a clip or an optional field deletes it", () => {
    const before = sampleEdit();
    before.zooms[0].easeInMs = 200;
    const doc = editToDoc(before, { sourceDurationMs: DURATION_MS });
    const { easeInMs: _removed, ...zoomWithoutEase } = before.zooms[0];
    const after: VideoEdit = {
      ...before,
      clips: before.clips.slice(1),
      zooms: [zoomWithoutEase],
    };
    applyEditDiff(doc, before, after);
    doc.commit();
    expect(docToEdit(doc)).toEqual(after);
  });
});

describe("fractional index", () => {
  test("keys stay ordered under repeated inserts at the same spot", () => {
    const keys = keysBetween(null, null, 5);
    expect([...keys].sort()).toEqual(keys);
    let upper = keys[1];
    for (let i = 0; i < 200; i++) {
      const key = keyBetween(keys[0], upper);
      expect(key > keys[0] && key < upper).toBe(true);
      upper = key;
    }
  });
});
