// Reading the file in ranges, for the decoder reader.

import type { ByteSource } from "@/studio/lib/mp4-demux";

const BLOCK_BYTES = 4 * 1024 * 1024;
const MAX_CACHED_BLOCKS = 4;
/** A server without range support sends the whole file: accept it up to this size. */
const MAX_WHOLE_FILE_BYTES = 256 * 1024 * 1024;
const HTTP_PARTIAL_CONTENT = 206;
const HTTP_RANGE_NOT_SATISFIABLE = 416;

/**
 * Reads a URL in 4 MB blocks with a small cache. Frames of a recording lie one
 * after the other in the file, so sequential decoding costs one request per
 * block, not one per frame.
 */
export const createHttpSource = (
  url: string,
  signal?: AbortSignal
): ByteSource => {
  const blocks = new Map<number, Promise<Uint8Array>>();
  let whole: Uint8Array | null = null;
  // Read through a call: `whole` is set inside `fetchRange` while `read`
  // awaits, which the type checker cannot see on the variable itself.
  const wholeFile = (): Uint8Array | null => whole;

  const fetchRange = async (
    start: number,
    length: number
  ): Promise<Uint8Array> => {
    const response = await fetch(url, {
      headers: { Range: `bytes=${start}-${start + length - 1}` },
      signal,
    });
    if (response.status === HTTP_PARTIAL_CONTENT) {
      return new Uint8Array(await response.arrayBuffer());
    }
    if (response.status === HTTP_RANGE_NOT_SATISFIABLE) {
      return new Uint8Array(0);
    }
    if (!response.ok) {
      throw new Error(`Reading the recording failed (${response.status})`);
    }
    // The range was ignored and the whole file is on its way.
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (!(declared > 0 && declared <= MAX_WHOLE_FILE_BYTES)) {
      await response.body?.cancel();
      throw new Error("The recording cannot be read in parts");
    }
    whole = new Uint8Array(await response.arrayBuffer());
    return whole.subarray(start, start + length);
  };

  const block = (index: number): Promise<Uint8Array> => {
    const cached = blocks.get(index);
    if (cached) {
      // Move to the end: the map's order is the eviction order.
      blocks.delete(index);
      blocks.set(index, cached);
      return cached;
    }
    const loading = fetchRange(index * BLOCK_BYTES, BLOCK_BYTES);
    blocks.set(index, loading);
    loading.catch(() => blocks.delete(index));
    if (blocks.size > MAX_CACHED_BLOCKS) {
      const [oldest] = blocks.keys();
      if (oldest !== undefined) {
        blocks.delete(oldest);
      }
    }
    return loading;
  };

  return {
    read: async (offset, length) => {
      if (length <= 0) {
        return new Uint8Array(0);
      }
      if (whole) {
        return whole.subarray(offset, offset + length);
      }
      const first = Math.floor(offset / BLOCK_BYTES);
      const last = Math.floor((offset + length - 1) / BLOCK_BYTES);
      if (last - first >= MAX_CACHED_BLOCKS - 1) {
        // Larger than the cache (a big index): one request for all of it.
        return fetchRange(offset, length);
      }
      const result = new Uint8Array(length);
      let written = 0;
      for (let index = first; index <= last; index++) {
        const data = await block(index);
        const file = wholeFile();
        if (file) {
          return file.subarray(offset, offset + length);
        }
        const blockStart = index * BLOCK_BYTES;
        const from = Math.max(0, offset - blockStart);
        const to = Math.min(data.byteLength, offset + length - blockStart);
        if (to > from) {
          result.set(data.subarray(from, to), written);
          written += to - from;
        }
        if (data.byteLength < BLOCK_BYTES) {
          break; // End of the file.
        }
      }
      return written === length ? result : result.subarray(0, written);
    },
  };
};
