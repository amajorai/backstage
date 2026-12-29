import type { MediaFacts } from "@backstage/social/check";

/** Reads a stretch of the file. Shorter at the end of it. */
export type ReadBytes = (start: number, length: number) => Promise<Buffer>;

export interface FileFacts extends Omit<MediaFacts, "bytes"> {
  type: "image/jpeg" | "image/png" | "video/mp4";
}

const PNG_START = Buffer.from("89504e470d0a1a0a", "hex");
const JPEG_START = Buffer.from("ffd8ff", "hex");
const JPEG_HEAD_BYTES = 1_000_000;
const MAX_BOXES = 400;

interface Box {
  end: number;
  start: number;
  type: string;
}

function readPng(head: Buffer): FileFacts | null {
  if (head.length < 24 || head.toString("latin1", 12, 16) !== "IHDR") {
    return null;
  }
  return {
    height: head.readUInt32BE(20),
    kind: "image",
    seconds: null,
    type: "image/png",
    width: head.readUInt32BE(16),
  };
}

/** Whether a JPEG marker starts the frame that carries the picture's size. */
function isFrame(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc
  );
}

async function readJpeg(read: ReadBytes): Promise<FileFacts> {
  const facts: FileFacts = {
    height: null,
    kind: "image",
    seconds: null,
    type: "image/jpeg",
    width: null,
  };
  const head = await read(0, JPEG_HEAD_BYTES);
  let at = 2;
  while (at + 9 < head.length && head[at] === 0xff) {
    if (isFrame(head.readUInt8(at + 1))) {
      return {
        ...facts,
        height: head.readUInt16BE(at + 5),
        width: head.readUInt16BE(at + 7),
      };
    }
    at += 2 + head.readUInt16BE(at + 2);
  }
  return facts;
}

/** The boxes of an MP4 between two places, by their headers only. */
async function readBoxes(
  read: ReadBytes,
  from: number,
  to: number
): Promise<Box[]> {
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= to && boxes.length < MAX_BOXES) {
    const head = await read(at, 16);
    if (head.length < 8) {
      break;
    }
    const type = head.toString("latin1", 4, 8);
    let size = head.readUInt32BE(0);
    let start = at + 8;
    if (size === 1 && head.length === 16) {
      size = Number(head.readBigUInt64BE(8));
      start = at + 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < start - at) {
      break;
    }
    boxes.push({ end: Math.min(at + size, to), start, type });
    at += size;
  }
  return boxes;
}

async function readSeconds(read: ReadBytes, box: Box): Promise<number | null> {
  const body = await read(box.start, 36);
  if (body.length < 36) {
    return null;
  }
  const long = body[0] === 1;
  const scale = body.readUInt32BE(long ? 20 : 12);
  const length = long
    ? Number(body.readBigUInt64BE(24))
    : body.readUInt32BE(16);
  return scale > 0 && length > 0 ? length / scale : null;
}

async function readSize(
  read: ReadBytes,
  track: Box
): Promise<{ height: number; width: number } | null> {
  const parts = await readBoxes(read, track.start, track.end);
  const header = parts.find((part) => part.type === "tkhd");
  if (!header || header.end - header.start < 44) {
    return null;
  }
  // A 3 by 3 matrix, then the size, both in 16.16 numbers.
  const tail = await read(header.end - 44, 44);
  if (tail.length < 44) {
    return null;
  }
  const turned = tail.readInt32BE(0) === 0;
  const width = Math.round(tail.readUInt32BE(36) / 65_536);
  const height = Math.round(tail.readUInt32BE(40) / 65_536);
  if (!(width && height)) {
    return null;
  }
  return turned ? { height: width, width: height } : { height, width };
}

async function readMp4(
  read: ReadBytes,
  bytes: number
): Promise<FileFacts | null> {
  const movie = (await readBoxes(read, 0, bytes)).find(
    (box) => box.type === "moov"
  );
  if (!movie) {
    return null;
  }
  const facts: FileFacts = {
    height: null,
    kind: "video",
    seconds: null,
    type: "video/mp4",
    width: null,
  };
  for (const box of await readBoxes(read, movie.start, movie.end)) {
    if (box.type === "mvhd") {
      facts.seconds = await readSeconds(read, box);
    } else if (box.type === "trak" && facts.width === null) {
      Object.assign(facts, await readSize(read, box));
    }
  }
  return facts;
}

/**
 * What a file really is, from its own bytes. Null when it is not a JPEG, a
 * PNG or a complete MP4, whatever its name says.
 */
export async function readFileFacts(
  read: ReadBytes,
  bytes: number
): Promise<FileFacts | null> {
  const head = await read(0, 32);
  if (head.subarray(0, 8).equals(PNG_START)) {
    return readPng(head);
  }
  if (head.subarray(0, 3).equals(JPEG_START)) {
    return await readJpeg(read);
  }
  if (head.toString("latin1", 4, 8) === "ftyp") {
    // QuickTime files look alike, but the networks take MP4.
    return head.toString("latin1", 8, 12) === "qt  "
      ? null
      : await readMp4(read, bytes);
  }
  return null;
}
