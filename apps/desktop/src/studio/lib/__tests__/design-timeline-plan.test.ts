import { describe, expect, test } from "bun:test";
import {
  clipsForNewPages,
  designTrackFileName,
  pageFileName,
  parseTimelineLink,
  TIMELINE_LINK_SCHEMA_VERSION,
  type TimelineLink,
  timelineSize,
} from "@/studio/lib/design-timeline-plan";
import type { Clip } from "@/studio/types";

const clip = (
  id: string,
  sourceStart: number,
  sourceEnd: number,
  speed = 1
): Clip => ({ id, sourceStart, sourceEnd, speed });

let counter = 0;
const nextId = () => {
  counter += 1;
  return `new-${counter}`;
};

describe("timelineSize", () => {
  test("keeps a design size that is already even and small enough", () => {
    expect(timelineSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(timelineSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
  });

  test("rounds odd sides to even numbers", () => {
    expect(timelineSize(1201, 627)).toEqual({ width: 1202, height: 628 });
  });

  test("brings the long side down to 3840 and keeps the shape", () => {
    expect(timelineSize(7680, 4320)).toEqual({ width: 3840, height: 2160 });
    expect(timelineSize(2000, 8000)).toEqual({ width: 960, height: 3840 });
  });

  test("never goes below 16 and falls back to 1920x1080 without a size", () => {
    expect(timelineSize(4000, 4)).toEqual({ width: 3840, height: 16 });
    expect(timelineSize(0, 0)).toEqual({ width: 1920, height: 1080 });
  });
});

describe("clipsForNewPages", () => {
  test("one untouched clip grows or shrinks with the pages and keeps its id", () => {
    expect(clipsForNewPages([clip("a", 0, 10_000)], 10_000, 15_000)).toEqual([
      clip("a", 0, 15_000),
    ]);
    expect(clipsForNewPages([clip("a", 0, 15_000)], 15_000, 5000)).toEqual([
      clip("a", 0, 5000),
    ]);
  });

  test("keeps a transition on the whole clip", () => {
    const withTransition: Clip = {
      ...clip("a", 0, 10_000),
      transitionIn: { type: "crossfade", durationMs: 300 },
    };
    expect(clipsForNewPages([withTransition], 10_000, 20_000)[0]).toEqual({
      ...withTransition,
      sourceEnd: 20_000,
    });
  });

  test("keeps cuts and adds the new pages at the end as one clip", () => {
    const clips = [clip("a", 0, 4000), clip("b", 6000, 10_000)];
    expect(clipsForNewPages(clips, 10_000, 15_000, () => "c")).toEqual([
      clip("a", 0, 4000),
      clip("b", 6000, 10_000),
      clip("c", 10_000, 15_000),
    ]);
  });

  test("cuts clips at the new end and drops the ones past it", () => {
    const clips = [clip("a", 0, 4000), clip("b", 6000, 14_000, 2)];
    expect(clipsForNewPages(clips, 15_000, 5000)).toEqual([clip("a", 0, 4000)]);
    expect(clipsForNewPages(clips, 15_000, 10_000)).toEqual([
      clip("a", 0, 4000),
      clip("b", 6000, 10_000, 2),
    ]);
  });

  test("a clip left shorter than the minimum is dropped", () => {
    const clips = [clip("a", 0, 4000), clip("b", 4990, 9000)];
    expect(clipsForNewPages(clips, 10_000, 5000)).toEqual([clip("a", 0, 4000)]);
  });

  test("clips of other media stay, and freeze frames hold a frame that exists", () => {
    const photo: Clip = { ...clip("p", 0, 3000), mediaId: "asset-1" };
    const frozen: Clip = { ...clip("f", 0, 2000), freezeAtMs: 9000 };
    expect(
      clipsForNewPages([clip("a", 0, 8000), photo, frozen], 10_000, 4000)
    ).toEqual([clip("a", 0, 4000), photo, { ...frozen, freezeAtMs: 3999 }]);
  });

  test("a lone clip of other media is not stretched", () => {
    const photo: Clip = { ...clip("p", 0, 10_000), mediaId: "asset-1" };
    expect(clipsForNewPages([photo], 10_000, 10_000)).toEqual([photo]);
  });

  test("nothing left, or no clips at all, gives one clip over the new track", () => {
    expect(
      clipsForNewPages([clip("a", 8000, 9000)], 10_000, 5000, nextId)
    ).toEqual([clip("new-1", 0, 5000)]);
    expect(clipsForNewPages([], 0, 5000, nextId)).toEqual([
      clip("new-2", 0, 5000),
    ]);
  });
});

describe("parseTimelineLink", () => {
  const link: TimelineLink = {
    schemaVersion: TIMELINE_LINK_SCHEMA_VERSION,
    projectId: "p1",
    projectDir: "C:/data/recordings/p1",
    origin: "design",
    designKey: "abc",
  };

  test("reads a current link", () => {
    expect(parseTimelineLink(link)).toEqual(link);
  });

  test("reads a link without a version as version 1 and keeps the origin", () => {
    const old = {
      projectId: "p1",
      projectDir: "C:/data/recordings/p1",
      origin: "video",
    };
    expect(parseTimelineLink(old)).toEqual({
      schemaVersion: TIMELINE_LINK_SCHEMA_VERSION,
      projectId: "p1",
      projectDir: "C:/data/recordings/p1",
      origin: "video",
    });
  });

  test("an unknown origin counts as a design link", () => {
    expect(parseTimelineLink({ ...link, origin: "other" })?.origin).toBe(
      "design"
    );
  });

  test("refuses a link from a newer app, or one without a project", () => {
    expect(parseTimelineLink({ ...link, schemaVersion: 99 })).toBeNull();
    expect(parseTimelineLink({ ...link, projectId: "" })).toBeNull();
    expect(parseTimelineLink({ ...link, projectDir: 3 })).toBeNull();
    expect(parseTimelineLink(null)).toBeNull();
    expect(parseTimelineLink("p1")).toBeNull();
  });
});

describe("file names", () => {
  test("pages are numbered from 1 with three digits", () => {
    expect(pageFileName(0)).toBe("page-001.jpg");
    expect(pageFileName(41)).toBe("page-042.jpg");
  });

  test("a remade track gets a new name each time", () => {
    expect(designTrackFileName(1_765_600_000_000)).toBe(
      "design-1765600000000.mp4"
    );
  });
});
