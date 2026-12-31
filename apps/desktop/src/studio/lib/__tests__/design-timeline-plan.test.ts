import { describe, expect, test } from "bun:test";
import {
  clipsForNewPages,
  designTrackFileName,
  editForNewPages,
  pageFileName,
  parseTimelineLink,
  TIMELINE_LINK_SCHEMA_VERSION,
  type TimelineLink,
  timelineSize,
} from "@/studio/lib/design-timeline-plan";
import {
  type Clip,
  createDefaultEdit,
  DEFAULT_TEXT_STYLE,
  type TextItem,
  type Track,
  type TrackItem,
  type VideoEdit,
} from "@/studio/types";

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

describe("editForNewPages", () => {
  const PAGE = 5000;
  const title = (id: string, start: number, durationMs = 2000): TextItem => ({
    id,
    type: "text",
    start,
    durationMs,
    text: DEFAULT_TEXT_STYLE,
  });
  const music = (start: number, length: number): TrackItem => ({
    id: "music",
    type: "media",
    mediaId: "song",
    start,
    sourceStart: 0,
    sourceEnd: length,
    speed: 1,
  });
  const track = (items: TrackItem[], extra: Partial<Track> = {}): Track => ({
    id: "t1",
    kind: "overlay",
    items,
    ...extra,
  });
  const editWith = (
    pages: number,
    tracks: Track[],
    clips = [clip("a", 0, pages * PAGE)]
  ): VideoEdit => ({ ...createDefaultEdit(pages * PAGE), clips, tracks });
  /** Changes the pages from one list of ids to another. */
  const change = (edit: VideoEdit, from: string, to: string): VideoEdit =>
    editForNewPages(
      edit,
      {
        oldDurationMs: from.length * PAGE,
        newDurationMs: to.length * PAGE,
        oldPageIds: [...from],
        newPageIds: [...to],
      },
      nextId
    );
  const places = (edit: VideoEdit) =>
    (edit.tracks ?? []).flatMap((each) =>
      each.items.map((item) => [item.id, item.start])
    );
  /** One title 1 second into each of pages A, B and C. */
  const threeTitles = () =>
    editWith(3, [
      track([title("a1", 1000), title("b1", 6000), title("c1", 11_000)]),
    ]);

  test("titles stay when the pages only look different", () => {
    const edit = threeTitles();
    expect(change(edit, "ABC", "ABC").tracks).toEqual(edit.tracks);
  });

  test("a removed page takes its titles along, the others move with theirs", () => {
    expect(places(change(threeTitles(), "ABC", "BC"))).toEqual([
      ["b1", 1000],
      ["c1", 6000],
    ]);
    expect(places(change(threeTitles(), "ABC", "AC"))).toEqual([
      ["a1", 1000],
      ["c1", 6000],
    ]);
    expect(places(change(threeTitles(), "ABC", "AB"))).toEqual([
      ["a1", 1000],
      ["b1", 6000],
    ]);
  });

  test("titles move with pages that were added before them or reordered", () => {
    expect(places(change(threeTitles(), "ABC", "XABC"))).toEqual([
      ["a1", 6000],
      ["b1", 11_000],
      ["c1", 16_000],
    ]);
    expect(places(change(threeTitles(), "ABC", "CAB"))).toEqual([
      ["c1", 1000],
      ["a1", 6000],
      ["b1", 11_000],
    ]);
  });

  test("a track with nothing left goes away", () => {
    const edit = editWith(2, [track([title("b1", 6000)])]);
    expect(change(edit, "AB", "A").tracks).toEqual([]);
  });

  test("a title over two pages loses the time on the removed one", () => {
    const edit = editWith(2, [track([title("t", 4000, 3000)])]);
    expect(change(edit, "AB", "B").tracks?.[0].items).toEqual([
      title("t", 0, 2000),
    ]);
    expect(change(edit, "AB", "A").tracks?.[0].items).toEqual([
      title("t", 4000, 1000),
    ]);
  });

  test("music over all pages plays on from the start", () => {
    const edit = editWith(3, [track([music(100, 14_000)], { kind: "audio" })]);
    expect(places(change(edit, "ABC", "BC"))).toEqual([["music", 0]]);
    expect(places(change(edit, "ABC", "BCA"))).toEqual([["music", 0]]);
    expect(places(change(edit, "ABC", "AC"))).toEqual([["music", 100]]);
    expect(change(edit, "ABC", "AC").tracks?.[0].items[0]).toEqual(
      music(100, 14_000)
    );
  });

  test("a title goes with its page when a little of it is on the next one", () => {
    const edit = editWith(2, [track([title("t", 4000, 1200)])]);
    expect(places(change(edit, "AB", "BA"))).toEqual([["t", 9000]]);
  });

  test("an end card keeps its distance to the end", () => {
    const edit = editWith(2, [track([title("end", 10_500)])]);
    expect(places(change(edit, "AB", "ABC"))).toEqual([["end", 15_500]]);
    expect(places(change(edit, "AB", "B"))).toEqual([["end", 5500]]);
  });

  test("speeds count, and a title on other media stays on it", () => {
    const photo: Clip = { ...clip("p", 0, 3000), mediaId: "asset-1" };
    const clips = [clip("a", 0, 10_000, 2), photo, clip("b", 10_000, 15_000)];
    const edit = editWith(
      3,
      [track([title("b1", 3000, 500), title("p1", 6000), title("c1", 9000)])],
      clips
    );
    // B is now first, C second. The photo stays in its place.
    const next = change(edit, "ABC", "BC");
    expect(next.clips).toEqual([clip("a", 0, 10_000, 2), photo]);
    expect(places(next)).toEqual([
      ["b1", 500],
      ["c1", 3000],
      ["p1", 6000],
    ]);
  });

  test("a locked track stays as it is", () => {
    const locked = track([title("b1", 6000)], { locked: true });
    const edit = editWith(2, [locked]);
    expect(change(edit, "AB", "A").tracks).toEqual([locked]);
  });

  test("without page ids the last pages count as the removed ones", () => {
    const next = editForNewPages(threeTitles(), {
      oldDurationMs: 3 * PAGE,
      newDurationMs: 2 * PAGE,
      newPageIds: ["B", "C"],
    });
    expect(places(next)).toEqual([
      ["a1", 1000],
      ["b1", 6000],
    ]);
  });

  test("a transition fits the clip that got shorter", () => {
    const second: Clip = {
      ...clip("b", 4000, 10_000),
      transitionIn: { type: "crossfade", durationMs: 2000 },
    };
    const edit = editWith(2, [], [clip("a", 0, 4000), second]);
    expect(change(edit, "AB", "A").clips).toEqual([
      clip("a", 0, 4000),
      {
        ...clip("b", 4000, 5000),
        transitionIn: { type: "crossfade", durationMs: 1000 },
      },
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

  test("reads the page ids, and leaves out ones that are not texts", () => {
    expect(
      parseTimelineLink({ ...link, pageIds: ["x", "y"] })?.pageIds
    ).toEqual(["x", "y"]);
    expect(parseTimelineLink({ ...link, pageIds: ["x", 2] })).toEqual(link);
    expect(parseTimelineLink({ ...link, pageIds: "x" })).toEqual(link);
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
