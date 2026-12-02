import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import { decodeDataUrl, installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeFetch } from "@/test-support/fake-fetch";
import { installFakeFileReader } from "@/test-support/fake-file-reader";

installFakeBrowser();
installFakeFileReader();
const fake = installFakeFetch();

// The real apng-js parses the bytes. Only its player is replaced: it draws
// through blob URLs and <img>, which tests have no decoder for. The stand-in
// records what the parser asks of it. After this file every call goes to the
// real module again.
const player = { log: [] as string[] };
let active = true;
const earlierApng = await import("apng-js");
const realParse = earlierApng.default;
mock.module("apng-js", () => ({
  ...earlierApng,
  default: (buffer: ArrayBuffer) => {
    const apng = realParse(buffer);
    if (active && !(apng instanceof Error)) {
      apng.getPlayer = (_ctx: unknown, autoPlay?: boolean) => {
        player.log.push(`getPlayer autoPlay=${autoPlay}`);
        return Promise.resolve({
          renderNextFrame: () => player.log.push("render"),
          stop: () => player.log.push("stop"),
        } as never);
      };
    }
    return apng;
  },
}));
afterAll(() => {
  active = false;
});

const { parseAPNGFromBuffer, parseAPNGFromUrl } = await import(
  "@/lib/apng-parser"
);

afterEach(() => {
  player.log = [];
  fake.reset();
});

// --- PNG bytes -------------------------------------------------------------

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];

/** One chunk; apng-js does not check the CRC, so it is left zero. */
const chunk = (type: string, data: number[]) => [
  ...u32(data.length),
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0,
];

const ihdr = (width: number, height: number) =>
  chunk("IHDR", [...u32(width), ...u32(height), 8, 6, 0, 0, 0]);

/** A frame control chunk with the delay as a fraction of a second. */
const fctl = (seq: number, w: number, h: number, num: number, den: number) =>
  chunk("fcTL", [...u32(seq), ...u32(w), ...u32(h), ...u32(0), ...u32(0), ...u16(num), ...u16(den), 0, 0]);

const png = (...chunks: number[][]): ArrayBuffer =>
  new Uint8Array([...SIGNATURE, ...chunks.flat()]).buffer;

const still = () => png(ihdr(64, 32), chunk("IDAT", [1, 2, 3]), chunk("IEND", []));

const animated = (delays: [number, number][]) =>
  png(
    ihdr(40, 20),
    chunk("acTL", [...u32(delays.length), ...u32(0)]),
    ...delays.flatMap(([num, den], i) => [
      fctl(i * 2, 40, 20, num, den),
      i === 0 ? chunk("IDAT", [9]) : chunk("fdAT", [...u32(i * 2 + 1), 9]),
    ]),
    chunk("IEND", [])
  );

const dataUrlOf = (buffer: ArrayBuffer) =>
  `data:image/png;base64,${Buffer.from(buffer).toString("base64")}`;

// --- tests -----------------------------------------------------------------

describe("parseAPNGFromBuffer", () => {
  test("renders every frame of an animation through the player", async () => {
    const parsed = await parseAPNGFromBuffer(
      animated([
        [1, 10],
        [50, 1000],
        [3, 0],
      ])
    );

    expect(parsed.isAnimated).toBe(true);
    expect(parsed.width).toBe(40);
    expect(parsed.height).toBe(20);
    expect(parsed.delays).toEqual([100, 50, 30]);
    expect(parsed.frames.map(decodeDataUrl)).toEqual(["40x20", "40x20", "40x20"]);
    expect(player.log).toEqual([
      "getPlayer autoPlay=false",
      "render",
      "render",
      "render",
      "stop",
    ]);
  });

  test("an animation of one frame is a still image with its delay", async () => {
    const buffer = animated([[1, 4]]);
    expect(await parseAPNGFromBuffer(buffer)).toEqual({
      frames: [dataUrlOf(buffer)],
      delays: [250],
      width: 40,
      height: 20,
      isAnimated: false,
    });
    expect(player.log).toEqual([]);
  });

  test("a zero delay still frame shows for 100 ms", async () => {
    const parsed = await parseAPNGFromBuffer(animated([[0, 10]]));
    expect(parsed.delays).toEqual([100]);
  });

  test("a plain PNG is one still frame at its own size (regression)", async () => {
    const buffer = still();
    expect(await parseAPNGFromBuffer(buffer)).toEqual({
      frames: [dataUrlOf(buffer)],
      delays: [100],
      width: 64,
      height: 32,
      isAnimated: false,
    });
  });

  test("something that is not a PNG throws", async () => {
    await expect(
      parseAPNGFromBuffer(new TextEncoder().encode("<html>").buffer)
    ).rejects.toThrow("Not a PNG");
  });
});

describe("parseAPNGFromUrl", () => {
  test("fetches and parses", async () => {
    const buffer = animated([
      [1, 10],
      [1, 10],
    ]);
    fake.respond = () => new Response(buffer);
    const parsed = await parseAPNGFromUrl("https://cdn/emoji.png");
    expect(parsed.frames).toHaveLength(2);
    expect(fake.requests[0]?.url.href).toBe("https://cdn/emoji.png");
  });

  test("an error status throws instead of parsing the error page (regression)", async () => {
    fake.respond = () => new Response("Not Found", { status: 404 });
    await expect(parseAPNGFromUrl("https://cdn/missing.png")).rejects.toThrow(
      "Failed to fetch the image: 404"
    );
  });
});
