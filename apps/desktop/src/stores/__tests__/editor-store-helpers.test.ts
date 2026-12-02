import { describe, expect, test } from "bun:test";
import {
  alignLabel,
  keepExistingLayerIds,
  pagesWithMoves,
} from "@/stores/editor-store-helpers";
import type { Layer, Page } from "@/stores/use-editor-store";

const layer = (id: string, x = 0, y = 0) =>
  ({ id, type: "text", x, y, width: 10, height: 10 }) as unknown as Layer;

describe("keepExistingLayerIds", () => {
  test("drops ids of layers the restored page does not have", () => {
    expect(
      keepExistingLayerIds(["a", "gone", "b"], [layer("b"), layer("a")])
    ).toEqual(["a", "b"]);
    expect(keepExistingLayerIds(["a"], [])).toEqual([]);
  });
});

describe("alignLabel", () => {
  test("names one edge, both centres, or any other mix", () => {
    expect(alignLabel(["left"])).toBe("Align Left");
    expect(alignLabel(["middle"])).toBe("Align Middle");
    expect(alignLabel(["center", "middle"])).toBe("Center");
    expect(alignLabel(["middle", "center"])).toBe("Center");
    expect(alignLabel(["left", "top"])).toBe("Align");
    expect(alignLabel([])).toBe("Align");
  });
});

describe("pagesWithMoves", () => {
  test("moves only the listed layers of the active page", () => {
    const pages: Page[] = [
      { id: "p1", layers: [layer("a"), layer("b")] },
      { id: "p2", layers: [layer("a")] },
    ];
    const next = pagesWithMoves(pages, 0, new Map([["a", { x: 5, y: 7 }]]));

    expect(next[0]?.layers.map((l) => [l.id, l.x, l.y])).toEqual([
      ["a", 5, 7],
      ["b", 0, 0],
    ]);
    expect(next[1]).toBe(pages[1]);
    expect(next[0]?.layers[1]).toBe(pages[0]?.layers[1]);
  });

  test("leaves the given pages unchanged", () => {
    const pages: Page[] = [{ id: "p1", layers: [layer("a", 1, 1)] }];
    pagesWithMoves(pages, 0, new Map([["a", { x: 9, y: 9 }]]));
    expect(pages[0]?.layers[0]).toMatchObject({ x: 1, y: 1 });
  });
});
