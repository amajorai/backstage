import { describe, expect, test } from "bun:test";
import {
  descend,
  readBoxes,
  readBoxHeader,
} from "@/studio/lib/mp4-demux/boxes";
import { expandRuns } from "@/studio/lib/mp4-demux/sample-tables";

/** Big-endian 32-bit bytes. */
const u32 = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];

const chars = (text: string): number[] =>
  [...text].map((char) => char.charCodeAt(0));

/** A box with a 32-bit size header around `body`. */
const box = (type: string, body: number[] = []): number[] => [
  ...u32(8 + body.length),
  ...chars(type),
  ...body,
];

const viewOf = (bytes: number[]): DataView =>
  new DataView(new Uint8Array(bytes).buffer);

describe("readBoxHeader", () => {
  test("reads a 32-bit size header", () => {
    const view = viewOf(box("free", [1, 2, 3]));
    expect(readBoxHeader(view, 0, 11)).toEqual({
      type: "free",
      size: 11,
      header: 8,
    });
  });

  test("reads a 64-bit size header", () => {
    const view = viewOf([...u32(1), ...chars("mdat"), ...u32(0), ...u32(40)]);
    expect(readBoxHeader(view, 0, 16)).toEqual({
      type: "mdat",
      size: 40,
      header: 16,
    });
    // The 64-bit size does not fit: no header.
    expect(readBoxHeader(view, 0, 12)).toBeNull();
  });

  test("is null when the header does not fit before the limit", () => {
    expect(readBoxHeader(viewOf(box("free")), 0, 7)).toBeNull();
  });
});

describe("readBoxes", () => {
  test("lists siblings and lets size 0 run to the end", () => {
    const bytes = [...box("ftyp", [1, 2]), ...u32(0), ...chars("mdat"), 9];
    expect(readBoxes(viewOf(bytes), 0, bytes.length)).toEqual([
      { type: "ftyp", body: 8, end: 10 },
      { type: "mdat", body: 18, end: 19 },
    ]);
  });

  test("stops at a box that claims more bytes than there are", () => {
    const bytes = [...box("free"), ...u32(99), ...chars("mdat")];
    expect(readBoxes(viewOf(bytes), 0, bytes.length)).toEqual([
      { type: "free", body: 8, end: 8 },
    ]);
  });
});

describe("descend", () => {
  const bytes = box("moov", [
    ...box("mvhd", [0]),
    ...box("trak", box("mdia", box("minf", box("stbl")))),
  ]);
  const view = viewOf(bytes);
  const [root] = readBoxes(view, 0, bytes.length);

  test("follows the first child of each type down the path", () => {
    if (!root) {
      throw new Error("fixture has no root box");
    }
    expect(descend(view, root, "trak", "mdia", "minf", "stbl")?.type).toBe(
      "stbl"
    );
    expect(descend(view, root)).toBe(root);
  });

  test("is null when any step is missing", () => {
    if (!root) {
      throw new Error("fixture has no root box");
    }
    expect(descend(view, root, "trak", "edts", "elst")).toBeNull();
    expect(descend(view, root, "udta")).toBeNull();
  });
});

describe("expandRuns", () => {
  /** A full box (version and flags, entry count) holding `entries` words. */
  const fullBox = (count: number, entries: number[]) => {
    const bytes = box("stts", [
      ...u32(0),
      ...u32(count),
      ...entries.flatMap(u32),
    ]);
    const view = viewOf(bytes);
    const [table] = readBoxes(view, 0, bytes.length);
    if (!table) {
      throw new Error("fixture has no table box");
    }
    return { view, table };
  };

  test("gives every sample the value of its run", () => {
    const { view, table } = fullBox(2, [2, 512, 3, 1024]);
    expect(expandRuns(view, table, 5, false)).toEqual({
      values: new Float64Array([512, 512, 1024, 1024, 1024]),
      covered: 5,
    });
  });

  test("stops at the sample count and reports a short table", () => {
    const { view, table } = fullBox(1, [4, 7]);
    expect(expandRuns(view, table, 2, false)?.covered).toBe(2);
    expect(expandRuns(view, table, 6, false)).toEqual({
      values: new Float64Array([7, 7, 7, 7, 0, 0]),
      covered: 4,
    });
  });

  test("reads signed values when asked", () => {
    const { view, table } = fullBox(1, [1, 0xff_ff_fc_00]);
    expect(expandRuns(view, table, 1, true)?.values[0]).toBe(-1024);
    expect(expandRuns(view, table, 1, false)?.values[0]).toBe(0xff_ff_fc_00);
  });

  test("is null when the table is cut short", () => {
    const { view, table } = fullBox(3, [1]);
    expect(expandRuns(view, table, 3, true)).toBeNull();
  });
});
