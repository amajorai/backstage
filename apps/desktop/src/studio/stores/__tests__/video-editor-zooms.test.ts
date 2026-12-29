import { describe, expect, test } from "bun:test";
import { MIN_ZOOM_SEGMENT_MS } from "@/studio/lib/zoom";
import { NEW_ZOOM_LENGTH_MS } from "@/studio/stores/video-editor-store";
import {
  DURATION,
  installManualClock,
  setup,
  zoom,
} from "./video-editor-store-fixtures";

installManualClock();

describe("zoom segments", () => {
  test("a zoom added at the playhead starts at its source time, with a fixed centre without cursor data", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setClipSpeed("c1", 2);
    // Output 1000 ms at 2x is source 2000 ms.
    state().setPlayhead(1000);
    state().addZoomAtPlayhead();
    const [added] = state().edit.zooms;
    expect(added.start).toBe(2000);
    expect(added.end).toBe(2000 + NEW_ZOOM_LENGTH_MS);
    expect(added.focus).toEqual({ mode: "fixed", x: 0.5, y: 0.5 });
    expect(added.origin).toBe("manual");
  });

  test("with cursor data a new zoom follows the cursor", () => {
    const { store } = setup({
      cursorTrack: {
        schemaVersion: 1,
        moves: [
          [0, 0.2, 0.2],
          [5000, 0.8, 0.8],
        ],
        clicks: [],
      },
    });
    store.getState().addZoomAtPlayhead();
    expect(store.getState().edit.zooms[0].focus).toEqual({ mode: "cursor" });
  });

  test("adding inside an existing zoom selects it instead of stacking one", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 1000, 3000)] }),
      "Seed"
    );
    state().setPlayhead(2000);
    state().addZoomAtPlayhead();
    expect(state().edit.zooms).toHaveLength(1);
    expect(state().selection).toEqual({ kind: "zoom", id: "z1" });
  });

  test("a new zoom stops at the next one and is refused when there is no room", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 2000, 3000)] }),
      "Seed"
    );
    state().setPlayhead(1000);
    state().addZoomAtPlayhead();
    const added = state().edit.zooms.find((z) => z.id !== "z1");
    expect(added?.start).toBe(1000);
    expect(added?.end).toBe(2000);
    // 100 ms before the end of the recording is shorter than a zoom may be.
    state().setPlayhead(DURATION - 100);
    const before = state().edit.zooms.length;
    state().addZoomAtPlayhead();
    expect(state().edit.zooms).toHaveLength(before);
  });

  test("moving a zoom keeps its length and stops at its neighbours", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [
          zoom("a", 0, 1000),
          zoom("b", 2000, 3000, "auto"),
          zoom("c", 5000, 6000),
        ],
      }),
      "Seed"
    );
    state().setZoomRange("b", "move", 4800, 5800);
    const b = () => state().edit.zooms.find((z) => z.id === "b");
    expect([b()?.start, b()?.end]).toEqual([4000, 5000]);
    expect(b()?.origin).toBe("manual");
    expect(state().undoLabel).toBe("Move zoom");
    state().setZoomRange("b", "move", -500, 500);
    expect([b()?.start, b()?.end]).toEqual([1000, 2000]);
  });

  test("resizing keeps the minimum length and the other edge", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [zoom("a", 1000, 3000), zoom("b", 4000, 5000)],
      }),
      "Seed"
    );
    const a = () => state().edit.zooms.find((z) => z.id === "a");
    state().setZoomRange("a", "start", 2900, 0);
    expect([a()?.start, a()?.end]).toEqual([3000 - MIN_ZOOM_SEGMENT_MS, 3000]);
    state().setZoomRange("a", "end", 0, 99_999);
    expect([a()?.start, a()?.end]).toEqual([3000 - MIN_ZOOM_SEGMENT_MS, 4000]);
    state().setZoomRange("a", "end", 0, 0);
    expect(a()?.end).toBe(3000);
    expect(state().undoLabel).toBe("Resize zoom");
    const before = state().edit;
    state().setZoomRange("missing", "move", 0, 1);
    expect(state().edit).toBe(before);
  });

  test("regenerating replaces automatic zooms and keeps the user's", () => {
    const { store } = setup({
      cursorTrack: {
        schemaVersion: 1,
        moves: [[0, 0.5, 0.5]],
        clicks: [
          [1000, 0.5, 0.5, "left", 1],
          [1100, 0.5, 0.5, "left", 0],
          [7000, 0.4, 0.4, "left", 1],
          [7100, 0.4, 0.4, "left", 0],
        ],
      },
    });
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [zoom("old-auto", 8000, 9500, "auto"), zoom("mine", 0, 2000)],
      }),
      "Seed"
    );
    state().regenerateAutoZooms();
    const zooms = state().edit.zooms;
    expect(zooms.find((z) => z.id === "mine")).toBeDefined();
    expect(zooms.find((z) => z.id === "old-auto")).toBeUndefined();
    // The click at 1000 ms overlaps the manual zoom and is dropped; the one
    // at 7000 ms becomes a zoom from 500 ms before to 1800 ms after it.
    const autos = zooms.filter((z) => z.origin === "auto");
    expect(autos.map((z) => [z.start, z.end])).toEqual([[6500, 8800]]);
    expect(state().undoLabel).toBe("Generate zooms");
  });

  test("deleting the selected zoom", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 1000, 3000)] }),
      "Seed"
    );
    state().select({ kind: "zoom", id: "z1" });
    state().removeSelection();
    expect(state().edit.zooms).toEqual([]);
    expect(state().selection).toBeNull();
    state().removeSelection();
    expect(state().undoLabel).toBe("Delete zoom");
  });
});
