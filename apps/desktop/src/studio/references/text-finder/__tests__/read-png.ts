import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { paint } from "@/studio/references/text-finder/__tests__/paint";
import type { Picture } from "@/studio/references/text-finder/picture";

const SIGNATURE_BYTES = 8;
/** Length and kind before the content of a chunk, a checksum after it. */
const CHUNK_HEAD_BYTES = 8;
const CHUNK_TAIL_BYTES = 4;
/** 8 bits a colour, RGB, the usual packing and filters, rows in order. */
const PLAIN_RGB = [8, 2, 0, 0, 0];

/**
 * Reads only the PNG that lies next to this file: plain RGB, and every row
 * saved without a filter, so that it needs no image library.
 */
export const readPlainPng = (path: string): Picture => {
  const file = readFileSync(path);
  const packed: Buffer[] = [];
  let width = 0;
  let height = 0;
  let at = SIGNATURE_BYTES;
  while (at < file.length) {
    const length = file.readUInt32BE(at);
    const kind = file.toString("latin1", at + 4, at + CHUNK_HEAD_BYTES);
    const start = at + CHUNK_HEAD_BYTES;
    const content = file.subarray(start, start + length);
    if (kind === "IHDR") {
      width = content.readUInt32BE(0);
      height = content.readUInt32BE(4);
      if (PLAIN_RGB.some((value, index) => content[8 + index] !== value)) {
        throw new Error("Save the picture as plain 8-bit RGB");
      }
    }
    if (kind === "IDAT") {
      packed.push(content);
    }
    at = start + length + CHUNK_TAIL_BYTES;
  }
  const rows = inflateSync(Buffer.concat(packed));
  const rowBytes = width * 3 + 1;
  return paint(width, height, (x, y) => {
    if (rows[y * rowBytes] !== 0) {
      throw new Error("Save the picture without row filters");
    }
    const pixel = y * rowBytes + 1 + x * 3;
    return [rows[pixel], rows[pixel + 1], rows[pixel + 2]];
  });
};
