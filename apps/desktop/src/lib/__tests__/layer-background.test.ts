import { describe, expect, test } from "bun:test";
import {
  backgroundInsertIndex,
  coverFit,
  planSetAsBackground,
} from "@/lib/layer-background";
import {
  groupLayer,
  imageLayer,
  pageBackground,
  rectLayer,
  storeWithLayers,
  textLayer,
} from "@/test-support/editor-layers";

const page = { width: 1280, height: 720 };

describe("Set as Background (B1)", () => {
  test("the photo goes right above the locked Background rect, not under it", () => {
    const store = storeWithLayers([
      pageBackground(1280, 720),
      textLayer("title"),
      imageLayer("photo", { x: 300, y: 200, width: 640, height: 360 }),
    ]);
    store.getState().setLayerAsBackground("photo");
    expect(store.getState().layers.map((l) => l.id)).toEqual([
      "bg",
      "photo",
      "title",
    ]);
    expect(store.getState().historyPast.at(-1)?.label).toBe("Set Background");
  });

  test("the photo covers the page and keeps its shown aspect ratio", () => {
    const store = storeWithLayers([
      pageBackground(1280, 720),
      imageLayer("photo", { x: 50, y: 60, width: 400, height: 400, rotation: 30 }),
    ]);
    store.getState().setLayerAsBackground("photo");
    const photo = store.getState().layers[1];
    // A square photo on a 16:9 page: 1280 wide, cut top and bottom
    expect(photo).toMatchObject({
      x: 0,
      y: -280,
      width: 1280,
      height: 1280,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
    });
  });

  test("a scaled photo is sized by what it shows", () => {
    const result = planSetAsBackground(
      [imageLayer("p", { width: 100, height: 100, scaleX: 4, scaleY: 1 })],
      "p",
      page
    );
    // Shown 400 x 100 (4:1) on a 16:9 page: height decides
    expect(result?.[0]).toMatchObject({ width: 2880, height: 720, x: -800, y: 0 });
  });

  test("a group child leaves its group", () => {
    const result = planSetAsBackground(
      [
        pageBackground(1280, 720),
        groupLayer("g"),
        imageLayer("p", { groupId: "g" }),
        rectLayer("r", { groupId: "g" }),
      ],
      "p",
      page
    );
    expect(result?.map((l) => l.id)).toEqual(["bg", "p", "g", "r"]);
    expect(result?.[1].groupId).toBeUndefined();
    expect(result?.[3].groupId).toBe("g");
  });

  test("without a locked page base the layer goes to the bottom", () => {
    const result = planSetAsBackground(
      [rectLayer("a"), rectLayer("fill", { name: "Background" })],
      "fill",
      page
    );
    expect(result?.map((l) => l.id)).toEqual(["fill", "a"]);
    expect(result?.[0]).toMatchObject({ x: 0, y: 0, width: 1280, height: 720 });
  });

  test("a centred shape is centred on the page", () => {
    const result = planSetAsBackground(
      [rectLayer("e", { shapeType: "ellipse" })],
      "e",
      page
    );
    expect(result?.[0]).toMatchObject({ x: 640, y: 360, width: 1280, height: 720 });
  });

  test("a group header or an unknown id changes nothing", () => {
    expect(planSetAsBackground([groupLayer("g")], "g", page)).toBeNull();
    expect(planSetAsBackground([rectLayer("a")], "zz", page)).toBeNull();
  });

  test("insert index skips every locked full-page rect at the bottom", () => {
    const layers = [
      pageBackground(1280, 720, "bg1"),
      pageBackground(1280, 720, "bg2"),
      rectLayer("a"),
    ];
    expect(backgroundInsertIndex(layers, page)).toBe(2);
    // An unlocked full-page rect is user content, not the base
    expect(
      backgroundInsertIndex([pageBackground(1280, 720, "x"), rectLayer("u", { x: 0, y: 0, width: 1280, height: 720 })], page)
    ).toBe(1);
  });

  test("cover fit of an empty size falls back to the page", () => {
    expect(coverFit(0, 10, page)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });
});
