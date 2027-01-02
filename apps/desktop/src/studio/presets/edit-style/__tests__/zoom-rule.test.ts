import { describe, expect, test } from "bun:test";
import { LENGTH_MS } from "@/studio/presets/edit-style/__tests__/samples";
import { applyZoomRule, ownZooms } from "@/studio/presets/edit-style/zoom-rule";
import {
  createDefaultEdit,
  DEFAULT_ZOOM_EASE_MS,
  type VideoEdit,
  type ZoomSegment,
} from "@/studio/types";

const zoom = (id: string, more: Partial<ZoomSegment> = {}): ZoomSegment => ({
  id,
  start: 1000,
  end: 5000,
  scale: 2,
  focus: { mode: "cursor" },
  origin: "auto",
  ...more,
});

const editWith = (zooms: ZoomSegment[]): VideoEdit => ({
  ...createDefaultEdit(LENGTH_MS),
  zooms,
});

const SLOW = { scale: 1.2, easeMs: 3000 };

describe("the zooms of a style", () => {
  test("change how close and how fast, not where or when", () => {
    const edit = editWith([zoom("a"), zoom("b", { start: 9000, end: 12_000 })]);
    const after = applyZoomRule(edit, SLOW);
    expect(after.zooms).toEqual(
      edit.zooms.map((old) => ({
        ...old,
        scale: 1.2,
        easeInMs: 3000,
        easeOutMs: DEFAULT_ZOOM_EASE_MS,
      }))
    );
    expect(applyZoomRule(after, SLOW)).toEqual(after);
  });

  test("a quick zoom goes back as quickly", () => {
    const [only] = applyZoomRule(editWith([zoom("a")]), {
      scale: 1.5,
      easeMs: 200,
    }).zooms;
    expect(only).toMatchObject({ easeInMs: 200, easeOutMs: 200 });
  });

  test("leave the closer shots of the pace alone", () => {
    const punch = zoom("punch", { fromStyle: true, scale: 1.15 });
    const edit = editWith([punch, zoom("a")]);
    expect(ownZooms(edit).map(({ id }) => id)).toEqual(["a"]);
    expect(applyZoomRule(edit, SLOW).zooms[0]).toBe(punch);
  });

  test("never add a zoom, and keep locked ones", () => {
    const empty = editWith([]);
    expect(applyZoomRule(empty, SLOW)).toBe(empty);
    const locked = {
      ...editWith([zoom("a")]),
      mainTrack: { zoomsLocked: true },
    };
    expect(applyZoomRule(locked, SLOW)).toBe(locked);
  });
});
