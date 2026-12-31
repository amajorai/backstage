/**
 * Layer Export and groups: the file holds what the editor shows of the
 * chosen layers, and no choice on offer makes an empty file.
 */
import { describe, expect, test } from "bun:test";
import { getExportLayers } from "@/lib/export-layers";
import { layerChoices, selectLayers } from "@/lib/export-options";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";
import { group, rect } from "./layer-fixtures";

const box = (id: string, extra: Partial<ShapeLayer> = {}) =>
  rect(id, 0, 0, 10, 10, extra);

const ids = (layers: readonly Layer[]) => layers.map((l) => l.id);
const none = new Set<number>();

describe("a hidden group", () => {
  const nested = [
    box("bg"),
    group("outer", { visible: false }),
    box("child", { groupId: "outer" }),
    group("inner", { groupId: "outer" }),
    box("grandchild", { groupId: "inner" }),
  ];

  test("hides the layers of the groups inside it too, like the canvas", () => {
    expect(ids(getExportLayers(nested))).toEqual(["bg"]);
  });

  test("keeps them out of a file with picked layers", () => {
    expect(ids(selectLayers(nested, "select", 0, new Set([0, 2, 4])))).toEqual([
      "bg",
    ]);
  });

  test("a group id without a group hides nothing", () => {
    const orphan = [box("a", { groupId: "gone" })];
    expect(ids(getExportLayers(orphan))).toEqual(["a"]);
  });
});

describe("the choices of Layer Export", () => {
  const layers = [
    box("off", { visible: false }),
    group("card"),
    box("photo", { groupId: "card" }),
    group("labels", { groupId: "card" }),
    box("price", { groupId: "labels" }),
    box("title"),
    group("empty"),
  ];

  test("a single group exports everything in it", () => {
    const chosen = selectLayers(layers, "single", 1, none);
    expect(ids(getExportLayers(chosen))).toEqual(["photo", "price"]);
  });

  test("hidden layers and empty groups are not offered", () => {
    expect(layerChoices(layers, "single")).toEqual([1, 2, 3, 4, 5]);
  });

  test("the picks list the layers of a group, not the group", () => {
    expect(layerChoices(layers, "select")).toEqual([2, 4, 5]);
  });

  test("every single choice draws something", () => {
    for (const i of layerChoices(layers, "single")) {
      const chosen = selectLayers(layers, "single", i, none);
      expect(getExportLayers(chosen).length).toBeGreaterThan(0);
    }
  });
});
