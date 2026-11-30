// ISO BMFF boxes: headers, children and the counts of full-box tables.

export interface Box {
  type: string;
  /** First byte after the box header. */
  body: number;
  /** First byte after the box. */
  end: number;
}

export const BOX_HEADER_BYTES = 8;
export const LARGE_BOX_HEADER_BYTES = 16;

export const fourcc = (view: DataView, at: number): string =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3)
  );

/** Child boxes in `[from, to)`. Stops quietly at the first malformed header. */
export const readBoxes = (view: DataView, from: number, to: number): Box[] => {
  const boxes: Box[] = [];
  let at = from;
  while (at + BOX_HEADER_BYTES <= to) {
    let size = view.getUint32(at);
    let header = BOX_HEADER_BYTES;
    if (size === 1) {
      if (at + LARGE_BOX_HEADER_BYTES > to) {
        break;
      }
      size = Number(view.getBigUint64(at + BOX_HEADER_BYTES));
      header = LARGE_BOX_HEADER_BYTES;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) {
      break;
    }
    boxes.push({
      type: fourcc(view, at + 4),
      body: at + header,
      end: at + size,
    });
    at += size;
  }
  return boxes;
};

export const child = (view: DataView, parent: Box, type: string): Box | null =>
  readBoxes(view, parent.body, parent.end).find((box) => box.type === type) ??
  null;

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
