import { describe, expect, test } from "bun:test";
import {
  boxOverlaps,
  contentPoint,
  selectionBoxBetween,
} from "@/hooks/drag-selection-geometry";

describe("contentPoint", () => {
  test("takes off the container's place and adds its scroll", () => {
    expect(
      contentPoint(300, 500, { left: 100, top: 50 }, { left: 0, top: 1200 })
    ).toEqual({ x: 200, y: 1650 });
  });
});

describe("selectionBoxBetween", () => {
  test("a drag down and to the right starts at the press point", () => {
    expect(selectionBoxBetween({ x: 10, y: 20 }, { x: 110, y: 70 })).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    });
  });

  test("a drag up and to the left gives the same box", () => {
    expect(selectionBoxBetween({ x: 110, y: 70 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    });
  });

  test("a press without a move is an empty box at the point", () => {
    expect(selectionBoxBetween({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({
      x: 5,
      y: 5,
      width: 0,
      height: 0,
    });
  });
});

describe("boxOverlaps", () => {
  const tile = { x: 100, y: 100, width: 50, height: 50 };

  test("a box over part of a tile picks it", () => {
    expect(boxOverlaps({ x: 0, y: 0, width: 101, height: 101 }, tile)).toBe(
      true
    );
    expect(boxOverlaps({ x: 120, y: 120, width: 5, height: 5 }, tile)).toBe(
      true
    );
    expect(boxOverlaps({ x: 0, y: 0, width: 500, height: 500 }, tile)).toBe(
      true
    );
  });

  test("a box that only touches an edge does not pick it", () => {
    expect(boxOverlaps({ x: 0, y: 0, width: 100, height: 300 }, tile)).toBe(
      false
    );
    expect(boxOverlaps({ x: 150, y: 100, width: 20, height: 20 }, tile)).toBe(
      false
    );
    expect(boxOverlaps({ x: 100, y: 0, width: 50, height: 100 }, tile)).toBe(
      false
    );
  });

  test("a box beside or below a tile does not pick it", () => {
    expect(boxOverlaps({ x: 200, y: 100, width: 50, height: 50 }, tile)).toBe(
      false
    );
    expect(boxOverlaps({ x: 100, y: 200, width: 50, height: 50 }, tile)).toBe(
      false
    );
  });

  test("an empty box inside a tile still picks it", () => {
    expect(boxOverlaps({ x: 120, y: 120, width: 0, height: 0 }, tile)).toBe(
      true
    );
  });
});
