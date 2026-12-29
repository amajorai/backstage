import { expect, test } from "bun:test";
import { readFileFacts } from "./media-facts";
import { mp4Of, pngOf } from "./testing/bench";

const read = (file: Buffer) =>
  readFileFacts(
    (start, length) => Promise.resolve(file.subarray(start, start + length)),
    file.length
  );

test("reads the size of a PNG and a JPEG from the file", async () => {
  expect(await read(pngOf(1920, 1080))).toMatchObject({
    height: 1080,
    kind: "image",
    type: "image/png",
    width: 1920,
  });
  // A comment comes first, then the frame with the size.
  const jpeg = Buffer.from(
    "ffd8fffe0006aabbccddffc000110802d00500030122000211010311010000000000",
    "hex"
  );
  expect(await read(jpeg)).toMatchObject({
    height: 720,
    kind: "image",
    type: "image/jpeg",
    width: 1280,
  });
});

test("reads the length and the shown size of an MP4", async () => {
  expect(await read(mp4Of(42))).toEqual({
    height: 1080,
    kind: "video",
    seconds: 42,
    type: "video/mp4",
    width: 1920,
  });
  expect(await read(mp4Of(5, { turned: true }))).toMatchObject({
    height: 1920,
    width: 1080,
  });
});

test("does not take a file for what its name says", async () => {
  expect(
    await read(Buffer.from("<html>hello, this is a page</html>"))
  ).toBeNull();
  expect(await read(mp4Of(5, { brand: "qt  " }))).toBeNull();
  // Cut off before the part that describes the video.
  expect(await read(mp4Of(5).subarray(0, 300))).toBeNull();
});
