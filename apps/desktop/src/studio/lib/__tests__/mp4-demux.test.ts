import { describe, expect, test } from "bun:test";
import { type ByteSource, readVideoTrack } from "@/studio/lib/mp4-demux";
import {
  frameIndexAt,
  keyframeBefore,
  presentationOrder,
} from "@/studio/lib/mp4-demux/sample-lookup";
import type { Mp4Sample } from "@/studio/lib/mp4-demux/track";

// A hand-built MP4 with five frames in decode order I P B B P, the layout an
// encoder with B-frames writes: the P frame is stored before the two B frames
// that are shown before it, and an edit list moves the first frame to time 0.

const concat = (parts: readonly Uint8Array[]): Uint8Array => {
  let length = 0;
  for (const part of parts) {
    length += part.byteLength;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
};

const box = (type: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = concat(parts);
  const out = new Uint8Array(8 + body.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.byteLength);
  for (let index = 0; index < 4; index++) {
    out[4 + index] = type.charCodeAt(index);
  }
  out.set(body, 8);
  return out;
};

const u32 = (...values: number[]): Uint8Array => {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  for (const [index, value] of values.entries()) {
    view.setInt32(index * 4, value);
  }
  return out;
};

const u64 = (...values: number[]): Uint8Array => {
  const out = new Uint8Array(values.length * 8);
  const view = new DataView(out.buffer);
  for (const [index, value] of values.entries()) {
    view.setBigUint64(index * 8, BigInt(value));
  }
  return out;
};

const text = (value: string): Uint8Array =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));

const AVCC = Uint8Array.from([1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x00]);
const SAMPLE_SIZES = [10, 4, 6, 5, 7];
/** Three bytes of padding sit between the first and the second chunk. */
const SAMPLE_POSITIONS = [0, 10, 17, 23, 28];
const MEDIA_TIMESCALE = 30_000;

interface FileOptions {
  moovFirst?: boolean;
  largeOffsets?: boolean;
  entryType?: string;
  declaredSamples?: number;
  keyframes?: number[] | null;
}

const visualEntry = (type: string): Uint8Array => {
  const fields = new Uint8Array(78);
  const view = new DataView(fields.buffer);
  view.setUint16(24, 1920);
  view.setUint16(26, 1080);
  return box(type, fields, box("avcC", AVCC));
};

const buildMoov = (options: FileOptions, mediaStart: number): Uint8Array => {
  const chunkStarts = [
    mediaStart + (SAMPLE_POSITIONS[0] ?? 0),
    mediaStart + (SAMPLE_POSITIONS[2] ?? 0),
    mediaStart + (SAMPLE_POSITIONS[4] ?? 0),
  ];
  const keyframes = options.keyframes === undefined ? [1] : options.keyframes;
  const tables = [
    box("stsd", u32(0, 1), visualEntry(options.entryType ?? "avc1")),
    box("stts", u32(0, 1, 5, 1000)),
    box("ctts", u32(0, 4, 1, 2000, 1, 4000, 2, 1000, 1, 2000)),
    // Chunks 1 and 2 hold two samples each, chunk 3 holds one.
    box("stsc", u32(0, 2, 1, 2, 1, 3, 1, 1)),
    box(
      "stsz",
      u32(0, 0, options.declaredSamples ?? SAMPLE_SIZES.length, ...SAMPLE_SIZES)
    ),
    options.largeOffsets
      ? box("co64", u32(0, 3), u64(...chunkStarts))
      : box("stco", u32(0, 3, ...chunkStarts)),
  ];
  if (keyframes) {
    tables.push(box("stss", u32(0, keyframes.length, ...keyframes)));
  }
  return box(
    "moov",
    box("mvhd", u32(0, 0, 0, 1000, 167)),
    box(
      "trak",
      // One edit: media time 2000 is presentation time 0.
      box("edts", box("elst", u32(0, 1, 167, 2000, 65_536))),
      box(
        "mdia",
        box("mdhd", u32(0, 0, 0, MEDIA_TIMESCALE, 5000)),
        box("hdlr", u32(0, 0), text("vide"), u32(0, 0, 0)),
        box("minf", box("stbl", ...tables))
      )
    )
  );
};

const buildFile = (options: FileOptions = {}): Uint8Array => {
  const ftyp = box("ftyp", text("isom"), u32(512), text("isomavc1"));
  const media = new Uint8Array(35);
  for (const [index, position] of SAMPLE_POSITIONS.entries()) {
    media.fill(index + 1, position, position + (SAMPLE_SIZES[index] ?? 0));
  }
  const mdat = box("mdat", media);
  if (options.moovFirst) {
    const moovLength = buildMoov(options, 0).byteLength;
    const mediaStart = ftyp.byteLength + moovLength + 8;
    return concat([ftyp, buildMoov(options, mediaStart), mdat]);
  }
  return concat([ftyp, mdat, buildMoov(options, ftyp.byteLength + 8)]);
};

const memorySource = (bytes: Uint8Array): ByteSource => ({
  read: (offset, length) =>
    Promise.resolve(bytes.subarray(offset, offset + length)),
});

const sample = (
  ptsUs: number,
  keyframe: boolean,
  index: number
): Mp4Sample => ({
  offset: index * 10,
  size: 10,
  dtsUs: index * 1000,
  ptsUs,
  durationUs: 1000,
  keyframe,
});

describe("readVideoTrack", () => {
  test("reads codec, size and the sample table with the index after the media", async () => {
    const file = buildFile();
    const track = await readVideoTrack(memorySource(file));
    expect(track).not.toBeNull();
    expect(track?.codec).toBe("avc1.640028");
    expect(track?.width).toBe(1920);
    expect(track?.height).toBe(1080);
    expect(Array.from(track?.description ?? [])).toEqual(Array.from(AVCC));
    expect(track?.samples.map((entry) => entry.size)).toEqual(SAMPLE_SIZES);
    expect(track?.samples.map((entry) => entry.dtsUs)).toEqual([
      0, 33_333, 66_667, 100_000, 133_333,
    ]);
    // Decode order I P B B P: the P frame is shown after the two B frames.
    expect(track?.samples.map((entry) => entry.ptsUs)).toEqual([
      0, 100_000, 33_333, 66_667, 133_333,
    ]);
    expect(track?.samples.map((entry) => entry.durationUs)).toEqual([
      33_333, 33_333, 33_333, 33_333, 33_333,
    ]);
    expect(track?.samples.map((entry) => entry.keyframe)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  test("every sample offset points at that sample's bytes", async () => {
    for (const options of [
      {},
      { moovFirst: true },
      { moovFirst: true, largeOffsets: true },
    ]) {
      const file = buildFile(options);
      const track = await readVideoTrack(memorySource(file));
      expect(track?.samples.length).toBe(5);
      for (const [index, entry] of (track?.samples ?? []).entries()) {
        const bytes = file.subarray(entry.offset, entry.offset + entry.size);
        expect(Array.from(bytes)).toEqual(
          new Array(SAMPLE_SIZES[index]).fill(index + 1)
        );
      }
    }
  });

  test("without a key frame table every frame is a key frame", async () => {
    const track = await readVideoTrack(
      memorySource(buildFile({ keyframes: null }))
    );
    expect(track?.samples.every((entry) => entry.keyframe)).toBe(true);
  });

  test("gives null for what it cannot decode, never a wrong table", async () => {
    const notMp4 = text("this is not a video file at all, just some text");
    expect(await readVideoTrack(memorySource(notMp4))).toBeNull();
    expect(await readVideoTrack(memorySource(new Uint8Array(0)))).toBeNull();
    // Another codec.
    expect(
      await readVideoTrack(memorySource(buildFile({ entryType: "hvc1" })))
    ).toBeNull();
    // The size table says six samples but holds five.
    expect(
      await readVideoTrack(memorySource(buildFile({ declaredSamples: 6 })))
    ).toBeNull();
    // A stream that does not start with a key frame.
    expect(
      await readVideoTrack(memorySource(buildFile({ keyframes: [2] })))
    ).toBeNull();
    // The file ends inside the index.
    const file = buildFile();
    expect(
      await readVideoTrack(memorySource(file.subarray(0, file.byteLength - 40)))
    ).toBeNull();
  });
});

describe("frame lookup", () => {
  const samples = [
    sample(0, true, 0),
    sample(100_000, false, 1),
    sample(33_333, false, 2),
    sample(66_667, false, 3),
    sample(133_333, false, 4),
  ];
  const order = presentationOrder(samples);

  test("presentation order sorts by the time a frame is shown", () => {
    expect(Array.from(order)).toEqual([0, 2, 3, 1, 4]);
  });

  test("the frame at a time is the last one shown at or before it", () => {
    expect(frameIndexAt(samples, order, -5)).toBe(0);
    expect(frameIndexAt(samples, order, 0)).toBe(0);
    expect(frameIndexAt(samples, order, 33_332)).toBe(0);
    expect(frameIndexAt(samples, order, 33_333)).toBe(2);
    expect(frameIndexAt(samples, order, 50_000)).toBe(2);
    expect(frameIndexAt(samples, order, 99_999)).toBe(3);
    expect(frameIndexAt(samples, order, 100_000)).toBe(1);
    expect(frameIndexAt(samples, order, 1_000_000_000)).toBe(4);
  });

  test("decoding starts at the last key frame before the wanted frame", () => {
    const stream = [
      sample(0, true, 0),
      sample(1000, false, 1),
      sample(2000, false, 2),
      sample(4000, true, 3),
      // Stored after the key frame but shown before it (open GOP).
      sample(3000, false, 4),
      sample(5000, false, 5),
    ];
    expect(keyframeBefore(stream, 0)).toBe(0);
    expect(keyframeBefore(stream, 2)).toBe(0);
    expect(keyframeBefore(stream, 3)).toBe(3);
    expect(keyframeBefore(stream, 5)).toBe(3);
    expect(keyframeBefore(stream, 4)).toBe(0);
    expect(keyframeBefore(stream, 99)).toBe(0);
  });
});
