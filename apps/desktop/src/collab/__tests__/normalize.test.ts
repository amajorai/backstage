import { describe, expect, test } from "bun:test";
import {
  DURATION_MS,
  invariantErrors,
  sampleEdit,
} from "@/collab/__tests__/fixtures";
import {
  normalizeDoc,
  normalizeEdit,
  RESTORED_CLIP_ID,
} from "@/collab/normalize";
import { applyEditDiff, docToEdit, editToDoc } from "@/collab/schema";
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_FRAME_STYLE,
  type VideoEdit,
} from "@/studio/types";

/** What a merge of two concurrent splits/trims of clip-b can look like. */
const mergedMess = (): VideoEdit => ({
  ...sampleEdit(),
  clips: [
    { id: "clip-b", sourceStart: 25_000, sourceEnd: 40_000, speed: 1 },
    { id: "clip-a", sourceStart: 0, sourceEnd: 20_000, speed: 1 },
    { id: "split-2", sourceStart: 35_000, sourceEnd: 60_000, speed: 1 },
    { id: "split-1", sourceStart: 35_000, sourceEnd: 70_000, speed: 12 },
  ],
  zooms: [
    {
      id: "z2",
      start: 4000,
      end: 7000,
      scale: 9,
      focus: { mode: "cursor" },
      origin: "manual",
    },
    {
      id: "z1",
      start: 2000,
      end: 5000,
      scale: 2,
      focus: { mode: "cursor" },
      origin: "auto",
    },
    {
      id: "z-out",
      start: 59_900,
      end: 65_000,
      scale: 2,
      focus: { mode: "cursor" },
      origin: "auto",
    },
  ],
});

describe("normalizeEdit", () => {
  test("fixes overlaps, bounds, speed and scale like the editor does", () => {
    const edit = normalizeEdit(mergedMess(), DURATION_MS);
    expect(invariantErrors(edit, DURATION_MS)).toEqual([]);
    expect(edit.clips).toEqual([
      { id: "clip-a", sourceStart: 0, sourceEnd: 20_000, speed: 1 },
      { id: "clip-b", sourceStart: 25_000, sourceEnd: 40_000, speed: 1 },
      // Same start: the lower id wins the overlap, on every peer.
      { id: "split-1", sourceStart: 40_000, sourceEnd: 60_000, speed: 8 },
    ]);
    expect(edit.zooms.map((zoom) => [zoom.id, zoom.start, zoom.end])).toEqual([
      ["z1", 2000, 5000],
      ["z2", 5000, 7000],
    ]);
    expect(edit.zooms[1].scale).toBe(5);
  });

  test("gives the same result whatever order the merge produced", () => {
    const mess = mergedMess();
    const reversed = {
      ...mess,
      clips: [...mess.clips].reverse(),
      zooms: [...mess.zooms].reverse(),
    };
    expect(normalizeEdit(reversed, DURATION_MS)).toEqual(
      normalizeEdit(mess, DURATION_MS)
    );
  });

  test("is idempotent", () => {
    const once = normalizeEdit(mergedMess(), DURATION_MS);
    expect(normalizeEdit(once, DURATION_MS)).toEqual(once);
  });

  test("restores the whole recording when a merge deleted every clip", () => {
    const edit = normalizeEdit({ ...sampleEdit(), clips: [] }, DURATION_MS);
    expect(edit.clips).toEqual([
      {
        id: RESTORED_CLIP_ID,
        sourceStart: 0,
        sourceEnd: DURATION_MS,
        speed: 1,
      },
    ]);
  });

  test("drops orphan entries and fills missing settings with defaults", () => {
    const broken = {
      ...sampleEdit(),
      clips: [
        ...sampleEdit().clips,
        { id: "half-deleted", sourceStart: 21_000 },
      ],
      zooms: [{ ...sampleEdit().zooms[0], focus: { mode: "fixed" } }],
      cursor: undefined,
    } as unknown as VideoEdit;
    const edit = normalizeEdit(broken, DURATION_MS);
    expect(edit.clips.map((clip) => clip.id)).toEqual(["clip-a", "clip-b"]);
    expect(edit.zooms[0].focus).toEqual({ mode: "cursor" });
    expect(edit.cursor.size).toBeGreaterThan(0);
  });

  test("a setting of another type gets its default, the others stay", () => {
    const written = {
      ...sampleEdit(),
      frame: { ...sampleEdit().frame, padding: "wide", radius: 0.1 },
      audio: { ...sampleEdit().audio, muted: "yes" },
      camera: 7,
    } as unknown as VideoEdit;
    const edit = normalizeEdit(written, DURATION_MS);
    expect(edit.frame.padding).toBe(DEFAULT_FRAME_STYLE.padding);
    expect(edit.frame.radius).toBe(0.1);
    expect(edit.audio.muted).toBe(DEFAULT_AUDIO_SETTINGS.muted);
    expect(edit.camera).toEqual(DEFAULT_CAMERA_SETTINGS);
  });
});

describe("normalizeDoc", () => {
  test("writes fixes only when something is wrong", () => {
    const doc = editToDoc(sampleEdit(), { sourceDurationMs: DURATION_MS });
    const version = doc.oplogVersion().encode();
    expect(normalizeDoc(doc).fixed).toBe(false);
    expect(doc.oplogVersion().encode()).toEqual(version);

    applyEditDiff(doc, docToEdit(doc), mergedMess());
    doc.commit();
    const result = normalizeDoc(doc);
    expect(result.fixed).toBe(true);
    expect(docToEdit(doc)).toEqual(result.edit);
    expect(normalizeDoc(doc).fixed).toBe(false);
  });
});
