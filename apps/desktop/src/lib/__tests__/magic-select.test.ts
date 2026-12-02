import { describe, expect, test } from "bun:test";
import {
  addToMask,
  buildSelectionSegments,
  drawMarchingAnts,
  fillPolygon,
  floodFill,
  subtractFromMask,
} from "@/lib/magic-select";

/** RGBA pixels from rows of colour letters. */
const COLORS: Record<string, number[]> = {
  r: [255, 0, 0, 255],
  R: [250, 10, 5, 255],
  b: [0, 0, 255, 255],
  t: [255, 0, 0, 0],
};
const image = (...rows: string[]) => ({
  data: new Uint8ClampedArray(
    rows.flatMap((row) => [...row].flatMap((c) => COLORS[c] ?? []))
  ),
  width: rows[0]?.length ?? 0,
  height: rows.length,
});

/** A mask as rows of 0 and 1, for readable expectations. */
const rowsOf = (mask: Uint8Array, width: number) => {
  const rows: string[] = [];
  for (let i = 0; i < mask.length; i += width) {
    rows.push([...mask.subarray(i, i + width)].join(""));
  }
  return rows;
};

const mask = (...rows: string[]) =>
  new Uint8Array(rows.flatMap((row) => [...row].map(Number)));

describe("floodFill", () => {
  test("fills the connected area of the clicked colour, four ways", () => {
    const { data, width, height } = image("rrb", "brb", "bbr");
    const filled = floodFill(data, width, height, 0, 0, 0);
    // The bottom right red only touches the area diagonally.
    expect(rowsOf(filled, width)).toEqual(["110", "010", "000"]);
  });

  test("tolerance takes in close colours, alpha counts too", () => {
    const { data, width, height } = image("rRt");
    expect(rowsOf(floodFill(data, width, height, 0, 0, 0), width)).toEqual([
      "100",
    ]);
    expect(rowsOf(floodFill(data, width, height, 0, 0, 10), width)).toEqual([
      "110",
    ]);
  });

  test("a click outside the picture starts at the nearest edge pixel", () => {
    const { data, width, height } = image("bb", "br");
    expect(rowsOf(floodFill(data, width, height, 9, 9.4, 0), width)).toEqual([
      "00",
      "01",
    ]);
  });
});

describe("buildSelectionSegments", () => {
  test("one pixel has four one pixel edges", () => {
    expect(buildSelectionSegments(mask("010", "000"), 3, 2)).toEqual({
      hSegs: [
        { y: 0, x1: 1, x2: 2 },
        { y: 1, x1: 1, x2: 2 },
      ],
      vSegs: [
        { x: 1, y1: 0, y2: 1 },
        { x: 2, y1: 0, y2: 1 },
      ],
    });
  });

  test("a full selection is outlined by the picture border", () => {
    expect(buildSelectionSegments(mask("11", "11"), 2, 2)).toEqual({
      hSegs: [
        { y: 0, x1: 0, x2: 2 },
        { y: 2, x1: 0, x2: 2 },
      ],
      vSegs: [
        { x: 0, y1: 0, y2: 2 },
        { x: 2, y1: 0, y2: 2 },
      ],
    });
  });

  test("nothing selected has no edges", () => {
    expect(buildSelectionSegments(mask("00", "00"), 2, 2)).toEqual({
      hSegs: [],
      vSegs: [],
    });
  });
});

describe("drawMarchingAnts", () => {
  test("draws every edge twice, white then black, offset by one dash", () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_target, name) => (...args: unknown[]) =>
          calls.push(`${String(name)}(${args.join(",")})`),
        set: (_target, name, value) => {
          calls.push(`${String(name)}=${value}`);
          return true;
        },
      }
    ) as CanvasRenderingContext2D;
    const segments = {
      hSegs: [{ y: 1, x1: 0, x2: 2 }],
      vSegs: [{ x: 3, y1: 0, y2: 1 }],
    };

    drawMarchingAnts(ctx, segments, 4, (x) => x * 10, (y) => y * 10, 2);

    expect(calls).toEqual([
      "save()",
      "lineWidth=2",
      "setLineDash(10,10)",
      "lineDashOffset=-4",
      "strokeStyle=#fff",
      "beginPath()",
      "moveTo(0,10)",
      "lineTo(20,10)",
      "moveTo(30,0)",
      "lineTo(30,10)",
      "stroke()",
      "setLineDash(10,10)",
      "lineDashOffset=-14",
      "strokeStyle=#000",
      "beginPath()",
      "moveTo(0,10)",
      "lineTo(20,10)",
      "moveTo(30,0)",
      "lineTo(30,10)",
      "stroke()",
      "restore()",
    ]);
  });
});

describe("fillPolygon", () => {
  test("fills the inside of a lasso", () => {
    const square = [
      { x: 1, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 3 },
      { x: 1, y: 3 },
    ];
    expect(rowsOf(fillPolygon(square, 5, 4), 5)).toEqual([
      "00000",
      "01110",
      "01110",
      "00000",
    ]);
  });

  test("a lasso past the picture is clipped; under three points is empty", () => {
    const big = [
      { x: -5, y: -5 },
      { x: 10, y: -5 },
      { x: 10, y: 10 },
      { x: -5, y: 10 },
    ];
    expect(rowsOf(fillPolygon(big, 2, 2), 2)).toEqual(["11", "11"]);
    expect(
      rowsOf(fillPolygon([{ x: 0, y: 0 }, { x: 2, y: 2 }], 2, 2), 2)
    ).toEqual(["00", "00"]);
  });
});

describe("mask arithmetic", () => {
  test("add is a union, subtract removes, inputs are kept", () => {
    const a = mask("1100");
    const b = mask("0110");
    expect([...addToMask(a, b)]).toEqual([1, 1, 1, 0]);
    expect([...subtractFromMask(a, b)]).toEqual([1, 0, 0, 0]);
    expect([...a]).toEqual([1, 1, 0, 0]);
  });
});
