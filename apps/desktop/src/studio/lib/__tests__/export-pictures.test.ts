import { describe, expect, test } from "bun:test";
import { EMPTY_FRAME_STATE } from "@/studio/lib/compositor";
import {
  PictureReaders,
  type PictureSource,
} from "@/studio/lib/export-pictures";
import type { PlannedPicture } from "@/studio/lib/frame-plan";
import type { FrameReader } from "@/studio/lib/frame-reader/types";

/** Readers that record every read as `<reader>@<media ms>`. */
const setup = () => {
  const reads: string[] = [];
  let opened = 0;
  const closed: number[] = [];
  const source: PictureSource = {
    file: { offsetMs: 100, width: 1920, height: 1080 },
    open: () => {
      const id = opened++;
      const reader: FrameReader = {
        kind: "seek",
        frameAt: (mediaMs) => {
          reads.push(`${id}@${mediaMs}`);
          return Promise.resolve({
            image: { id } as never,
            width: 0,
            height: 0,
          });
        },
        close: () => closed.push(id),
      };
      return Promise.resolve(reader);
    },
  };
  const readers = new PictureReaders((mediaId) =>
    mediaId === "primary" ? source : null
  );
  return { readers, reads, closed };
};

const picture = (
  key: string,
  sourceMs: number,
  mediaId = "primary"
): PlannedPicture => ({
  key,
  mediaId,
  sourceMs,
  state: EMPTY_FRAME_STATE,
});

describe("export pictures", () => {
  test("each clip keeps its reader; a transition opens a second one", async () => {
    const { readers, reads } = setup();
    await readers.read([picture("a", 1000)]);
    const both = await readers.read([picture("a", 1100), picture("b", 5000)]);
    await readers.read([picture("b", 5100)]);
    // Media time is source time less the file's offset.
    expect(reads).toEqual(["0@900", "0@1000", "1@4900", "1@5000"]);
    expect(readers.readerCount("primary")).toBe(2);
    // The file's size stands in when the reader reports none.
    expect(both.get("b")).toMatchObject({ width: 1920, height: 1080 });
  });

  test("media without a picture is left out, and close closes every reader", async () => {
    const { readers, closed } = setup();
    const out = await readers.read([
      picture("a", 0),
      picture("b", 0),
      picture("c", 0, "missing"),
    ]);
    expect([...out.keys()]).toEqual(["a", "b"]);
    readers.close();
    expect(closed).toEqual([0, 1]);
    expect(readers.readerCount("primary")).toBe(0);
  });
});
