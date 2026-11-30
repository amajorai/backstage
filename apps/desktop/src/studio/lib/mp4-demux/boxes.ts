// ISO BMFF boxes: headers, children and the counts of full-box tables.

export interface Box {
  type: string;
  /** First byte after the box header. */
  body: number;
  /** First byte after the box. */
  end: number;
}

interface BoxHeader {
  type: string;
  /** Declared size including the header; 0 means "to the end of the file". */
  size: number;
  /** Header length: 8 bytes, or 16 with a 64-bit size. */
  header: number;
}

export const BOX_HEADER_BYTES = 8;
/** Enough bytes to read any box header. */
export const LARGE_BOX_HEADER_BYTES = 16;

export const fourcc = (view: DataView, at: number): string =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3)
  );

/** The header of the box at `at`, or null when it does not fit before `to`. */
export const readBoxHeader = (
  view: DataView,
  at: number,
  to: number
): BoxHeader | null => {
  if (at + BOX_HEADER_BYTES > to) {
    return null;
  }
  const size = view.getUint32(at);
  const type = fourcc(view, at + 4);
  if (size !== 1) {
    return { type, size, header: BOX_HEADER_BYTES };
  }
  if (at + LARGE_BOX_HEADER_BYTES > to) {
    return null;
  }
  return {
    type,
    size: Number(view.getBigUint64(at + BOX_HEADER_BYTES)),
    header: LARGE_BOX_HEADER_BYTES,
  };
};

/** Child boxes in `[from, to)`. Stops quietly at the first malformed header. */
export const readBoxes = (view: DataView, from: number, to: number): Box[] => {
  const boxes: Box[] = [];
  let at = from;
  let found = readBoxHeader(view, at, to);
  while (found) {
    const size = found.size === 0 ? to - at : found.size;
    if (size < found.header || at + size > to) {
      break;
    }
    boxes.push({ type: found.type, body: at + found.header, end: at + size });
    at += size;
    found = readBoxHeader(view, at, to);
  }
  return boxes;
};

export const child = (view: DataView, parent: Box, type: string): Box | null =>
  readBoxes(view, parent.body, parent.end).find((box) => box.type === type) ??
  null;

/** The box at the end of `path`, following the first child of each type. */
export const descend = (
  view: DataView,
  from: Box,
  ...path: string[]
): Box | null => {
  let box: Box | null = from;
  for (const type of path) {
    box = box && child(view, box, type);
  }
  return box;
};

/** Entry count of a "full box" table, or null when the table is cut short. */
export const tableCount = (
  view: DataView,
  box: Box,
  entryBytes: number,
  countAt = 4
): number | null => {
  if (box.body + countAt + 4 > box.end) {
    return null;
  }
  const count = view.getUint32(box.body + countAt);
  if (box.body + countAt + 4 + count * entryBytes > box.end) {
    return null;
  }
  return count;
};

export const readTimescale = (view: DataView, header: Box): number => {
  // mvhd and mdhd share this layout: version 1 has 64-bit dates before it.
  const version = view.getUint8(header.body);
  const at = header.body + (version === 1 ? 20 : 12);
  return at + 4 <= header.end ? view.getUint32(at) : 0;
};
