import { describe, expect, test } from "bun:test";
import {
  estimateTextHeight,
  frameToLayerUpdate,
  getLayerBounds,
  getLayerFrame,
  getStackLayerBounds,
  type Rect,
  regularPolygonPoints,
  resizeFrame,
  starShapePoints,
} from "@/lib/layer-geometry";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";
import { group, image, measure50, rect, rounded, text } from "./layer-fixtures";

describe("visual bounds per layer type", () => {
  test("rect and image span x..x+w*scale from the top-left", () => {
    expect(
      rounded(getLayerBounds(rect("a", 10, 20, 100, 50, { scaleX: 2 })))
    ).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 200,
        height: 50,
      })
    );
    expect(
      rounded(getLayerBounds(image("i", 5, 5, 40, 30, { scaleY: 0.5 })))
    ).toEqual(
      rounded({
        x: 5,
        y: 5,
        width: 40,
        height: 15,
      })
    );
  });

  test("rotation turns around x/y (the node origin)", () => {
    expect(
      rounded(getLayerBounds(rect("a", 100, 100, 200, 100, { rotation: 90 })))
    ).toEqual(
      rounded({
        x: 0,
        y: 100,
        width: 100,
        height: 200,
      })
    );
  });

  test("negative scale (flipped by the transformer) mirrors around x/y", () => {
    expect(
      rounded(getLayerBounds(rect("a", 100, 0, 50, 10, { scaleX: -1 })))
    ).toEqual(
      rounded({
        x: 50,
        y: 0,
        width: 50,
        height: 10,
      })
    );
  });

  test("ellipse is centred on x/y, also rotated (B30)", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    expect(rounded(getLayerBounds(e))).toEqual(
      rounded({ x: 0, y: 50, width: 200, height: 100 })
    );
    expect(rounded(getLayerBounds({ ...e, rotation: 90 }))).toEqual(
      rounded({
        x: 50,
        y: 0,
        width: 100,
        height: 200,
      })
    );
    // 45 degrees: exact ellipse box, smaller than the rotated rectangle's
    const b = getLayerBounds({ ...e, rotation: 45 }) as Rect;
    const half = Math.sqrt((100 ** 2 + 50 ** 2) / 2);
    expect(b.width).toBeCloseTo(half * 2, 6);
    expect(b.height).toBeCloseTo(half * 2, 6);
  });

  test("polygon and star use their real vertices, centred on x/y", () => {
    const tri = rect("t", 0, 0, 200, 200, { shapeType: "polygon", sides: 3 });
    const h = 100 * Math.sin(Math.PI / 3);
    expect(rounded(getLayerBounds(tri))).toEqual(
      rounded({
        x: -h,
        y: -100,
        width: h * 2,
        height: 150,
      })
    );
    // radius is min(w, h) / 2, scale applies after
    const wide = rect("w", 0, 0, 400, 200, {
      shapeType: "polygon",
      sides: 4,
      scaleX: 2,
    });
    expect(rounded(getLayerBounds(wide))).toEqual(
      rounded({
        x: -200,
        y: -100,
        width: 400,
        height: 200,
      })
    );
    const star = rect("s", 0, 0, 200, 200, {
      shapeType: "star",
      starPoints: 5,
    });
    const b = getLayerBounds(star) as Rect;
    expect(b.y).toBeCloseTo(-100, 6);
    expect(b.y + b.height).toBeCloseTo(100 * Math.cos(Math.PI / 5), 6);
  });

  test("shape vertex helpers match Konva's formulas", () => {
    const square = regularPolygonPoints(10, 4);
    expect(square[0].x).toBeCloseTo(0, 6);
    expect(square[0].y).toBeCloseTo(-10, 6);
    expect(square[1].x).toBeCloseTo(10, 6);
    expect(starShapePoints(10, 5, 5)).toHaveLength(10);
    expect(regularPolygonPoints(10, 2)).toHaveLength(0);
  });

  test("text uses the measured height, ignores scale, adds background padding", () => {
    const t = text("t", { scaleX: 3, scaleY: 3 });
    expect(rounded(getLayerBounds(t, measure50))).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 300,
        height: 50,
      })
    );
    const withBg = text("t", { backgroundColor: "#000", backgroundPadding: 8 });
    expect(rounded(getLayerBounds(withBg, measure50))).toEqual(
      rounded({
        x: 2,
        y: 12,
        width: 316,
        height: 66,
      })
    );
    // An empty background colour draws no box
    const emptyBg = text("t", { backgroundColor: " " });
    expect(rounded(getLayerBounds(emptyBg, measure50))).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 300,
        height: 50,
      })
    );
  });

  test("text height estimate counts lines and wrapping when nothing is measured", () => {
    const t = text("t", { text: "a\nb", fontSize: 20, lineHeight: 1.5 });
    expect(estimateTextHeight(t)).toBeCloseTo(60, 6);
    // 300 px box, 10 px per char -> 30 chars per line -> 45 chars wrap to 2
    const long = text("t", { text: "x".repeat(45), fontSize: 20 });
    expect(estimateTextHeight(long)).toBeCloseTo(40, 6);
    expect(getLayerBounds(t)?.height).toBeCloseTo(60, 6);
  });

  test("group is the union of its visible descendants, header has no box", () => {
    const layers: Layer[] = [
      group("g"),
      rect("a", 0, 0, 10, 10, { groupId: "g" }),
      group("g2", { groupId: "g" }),
      rect("b", 90, 40, 10, 10, { groupId: "g2" }),
      rect("hidden", 500, 500, 10, 10, { groupId: "g", visible: false }),
    ];
    expect(getLayerBounds(layers[0])).toBeNull();
    expect(rounded(getStackLayerBounds(layers, layers[0]))).toEqual(
      rounded({
        x: 0,
        y: 0,
        width: 100,
        height: 50,
      })
    );
  });
});

describe("frame (Position panel)", () => {
  test("unrotated frame equals the visual box for every anchor convention", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    expect(rounded(getLayerFrame(e))).toEqual(
      rounded({ x: 0, y: 50, width: 200, height: 100 })
    );
    expect(getLayerFrame(group("g"))).toBeNull();
  });

  test("rotating through the frame keeps the centre (B41) for a rect", () => {
    const r = rect("a", 100, 100, 200, 100);
    const frame = getLayerFrame(r);
    expect(frame).not.toBeNull();
    const update = frameToLayerUpdate(r, {
      ...(frame as NonNullable<typeof frame>),
      rotation: 90,
    });
    expect(update).not.toBeNull();
    const rotated = { ...r, ...update } as ShapeLayer;
    const b = getLayerBounds(rotated) as Rect;
    expect(b.x + b.width / 2).toBeCloseTo(200, 6);
    expect(b.y + b.height / 2).toBeCloseTo(150, 6);
    expect(b.width).toBeCloseTo(100, 6);
    // The frame x/y do not move when only the rotation changes
    expect(rounded(getLayerFrame(rotated))).toEqual(
      rounded({
        x: 100,
        y: 100,
        width: 200,
        height: 100,
      })
    );
  });

  test("rotating an ellipse leaves x/y alone (it is centred already)", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    const frame = getLayerFrame(e);
    const update = frameToLayerUpdate(e, {
      ...(frame as NonNullable<typeof frame>),
      rotation: 33,
    });
    expect(update?.x).toBeCloseTo(100, 6);
    expect(update?.y).toBeCloseTo(100, 6);
  });

  test("setting x, y, w, h round-trips for scaled, flipped and rotated layers", () => {
    const cases: Layer[] = [
      image("i", 10, 20, 400, 300, { scaleX: 0.5, scaleY: 0.5, rotation: 30 }),
      rect("r", 10, 20, 100, 50, { scaleX: -1.5, rotation: -45 }),
      rect("p", 300, 200, 120, 120, {
        shapeType: "polygon",
        sides: 5,
        rotation: 12,
      }),
      rect("s", 300, 200, 120, 80, { shapeType: "star", scaleY: 2 }),
    ];
    for (const layer of cases) {
      const target = { x: 42, y: -7, width: 123, height: 77, rotation: 60 };
      const update = frameToLayerUpdate(layer, target);
      const moved = { ...layer, ...update } as Layer;
      expect(rounded(getLayerFrame(moved))).toEqual(rounded(target));
      expect(getLayerFrame(moved)?.rotation).toBe(60);
    }
  });

  test("a flipped layer stays flipped when resized", () => {
    const r = rect("r", 0, 0, 100, 50, { scaleX: -1 });
    const update = frameToLayerUpdate(r, {
      x: 0,
      y: 0,
      width: 200,
      height: 50,
      rotation: 0,
    });
    expect(update?.scaleX).toBeCloseTo(-2, 6);
  });

  test("text width changes the wrap width, not the scale", () => {
    const t = text("t", { backgroundColor: "#000", backgroundPadding: 5 });
    const frame = getLayerFrame(t, measure50);
    expect(frame?.width).toBeCloseTo(310, 6);
    const update = frameToLayerUpdate(
      t,
      { ...(frame as NonNullable<typeof frame>), width: 210 },
      measure50
    );
    expect(update?.width).toBeCloseTo(200, 6);
    expect(update?.scaleX).toBeUndefined();
    expect(update?.x).toBeCloseTo(10, 6);
    // Never narrower than the minimum box
    const tiny = frameToLayerUpdate(
      t,
      { ...(frame as NonNullable<typeof frame>), width: 1 },
      measure50
    );
    expect(tiny?.width).toBe(40);
  });

  test("resizeFrame keeps the aspect ratio only when asked", () => {
    const f = { x: 0, y: 0, width: 200, height: 100, rotation: 0 };
    expect(resizeFrame(f, "width", 100, true).height).toBeCloseTo(50, 6);
    expect(resizeFrame(f, "width", 100, false).height).toBe(100);
    expect(resizeFrame(f, "height", 50, true).width).toBeCloseTo(100, 6);
    expect(resizeFrame(f, "height", 0, false).height).toBe(1);
  });
});
