import { describe, expect, test } from "bun:test";
import {
  dragArea,
  ensureMinSize,
  fitRatio,
  HANDLES,
  handlePoint,
  hasRatio,
  moveRect,
  nudgeArea,
  resizeRect,
} from "@/capture/overlay/area-edit";

const viewport = { width: 1000, height: 600 };
const area = { x: 100, y: 100, width: 400, height: 200 };
const MIN = 32;

describe("handles", () => {
  test("eight handles on the corners and edge centres", () => {
    expect(HANDLES).toHaveLength(8);
    expect(handlePoint(area, "nw")).toEqual({ x: 100, y: 100 });
    expect(handlePoint(area, "se")).toEqual({ x: 500, y: 300 });
    expect(handlePoint(area, "n")).toEqual({ x: 300, y: 100 });
    expect(handlePoint(area, "e")).toEqual({ x: 500, y: 200 });
  });
});

describe("moving", () => {
  test("the whole area moves and stops at the edges", () => {
    expect(moveRect(area, { x: 50, y: -20 }, viewport)).toEqual({
      ...area,
      x: 150,
      y: 80,
    });
    expect(moveRect(area, { x: 900, y: -500 }, viewport)).toEqual({
      ...area,
      x: 600,
      y: 0,
    });
  });
});

describe("resizing", () => {
  test("a corner moves two edges, the opposite corner stays", () => {
    expect(resizeRect(area, "se", { x: 40, y: 10 }, viewport, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 440,
      height: 210,
    });
    expect(resizeRect(area, "nw", { x: -40, y: -10 }, viewport, MIN)).toEqual({
      x: 60,
      y: 90,
      width: 440,
      height: 210,
    });
  });

  test("an edge handle moves one edge only", () => {
    expect(resizeRect(area, "n", { x: 99, y: 30 }, viewport, MIN)).toEqual({
      x: 100,
      y: 130,
      width: 400,
      height: 170,
    });
  });

  test("edges stop at the viewport and at the smallest size, never flip", () => {
    expect(resizeRect(area, "w", { x: 1000, y: 0 }, viewport, MIN)).toEqual({
      x: 500 - MIN,
      y: 100,
      width: MIN,
      height: 200,
    });
    expect(resizeRect(area, "se", { x: 900, y: 900 }, viewport, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 900,
      height: 500,
    });
  });

  test("dragArea picks move or resize", () => {
    expect(dragArea(area, "move", { x: 10, y: 10 }, viewport, MIN)).toEqual({
      ...area,
      x: 110,
      y: 110,
    });
    expect(dragArea(area, "s", { x: 10, y: 10 }, viewport, MIN).height).toBe(
      210
    );
  });
});

describe("keys", () => {
  const plain = { shiftKey: false, altKey: false };

  test("arrows move by one, ten with Shift", () => {
    expect(nudgeArea(area, "ArrowRight", plain, viewport, MIN)?.x).toBe(101);
    expect(
      nudgeArea(
        area,
        "ArrowUp",
        { shiftKey: true, altKey: false },
        viewport,
        MIN
      )?.y
    ).toBe(90);
  });

  test("Alt with an arrow resizes from the right or bottom edge", () => {
    expect(
      nudgeArea(
        area,
        "ArrowRight",
        { shiftKey: false, altKey: true },
        viewport,
        MIN
      )
    ).toEqual({ ...area, width: 401 });
    expect(
      nudgeArea(
        area,
        "ArrowUp",
        { shiftKey: true, altKey: true },
        viewport,
        MIN
      )
    ).toEqual({ ...area, height: 190 });
  });

  test("other keys are not handled", () => {
    expect(nudgeArea(area, "a", plain, viewport, MIN)).toBeNull();
  });
});

describe("shapes", () => {
  test("the area keeps its size and centre", () => {
    const square = { x: 300, y: 200, width: 200, height: 200 };
    const tall = fitRatio(square, 1 / 4, viewport, MIN);
    expect(tall).toEqual({ x: 350, y: 100, width: 100, height: 400 });
    expect(hasRatio(tall, 1 / 4)).toBe(true);
    expect(hasRatio(tall, 1)).toBe(false);
    expect(fitRatio(tall, 1, viewport, MIN)).toEqual(square);
  });

  test("it gets smaller where the display ends", () => {
    const all = { x: 0, y: 0, width: 1000, height: 600 };
    expect(fitRatio(all, 1, viewport, MIN)).toEqual({
      x: 200,
      y: 0,
      width: 600,
      height: 600,
    });
  });

  test("it stays inside at a corner", () => {
    const corner = { x: 900, y: 500, width: 100, height: 100 };
    expect(fitRatio(corner, 4, viewport, MIN)).toEqual({
      x: 800,
      y: 525,
      width: 200,
      height: 50,
    });
  });

  test("no side goes below the smallest one", () => {
    const tiny = { x: 500, y: 300, width: 32, height: 32 };
    const wide = fitRatio(tiny, 2, viewport, MIN);
    expect(wide.height).toBe(32);
    expect(wide.width).toBe(64);
  });
});

describe("smallest size", () => {
  test("a tiny area grows around its centre and stays inside", () => {
    expect(
      ensureMinSize({ x: 500, y: 300, width: 10, height: 4 }, MIN, viewport)
    ).toEqual({ x: 489, y: 286, width: 32, height: 32 });
    expect(
      ensureMinSize({ x: 0, y: 0, width: 2, height: 2 }, MIN, viewport)
    ).toEqual({ x: 0, y: 0, width: 32, height: 32 });
    expect(ensureMinSize(area, MIN, viewport)).toEqual(area);
  });
});
