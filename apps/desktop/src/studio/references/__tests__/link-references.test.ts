import { beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import {
  VIDEO_A,
  VIDEO_B,
  waitingLink,
} from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const actions = await import("@/studio/references/reference-actions");
const { useWatchConsentStore } = await import(
  "@/studio/references/links/watch-consent"
);
const { useReadingStore } = await import("@/studio/references/reading-store");
const { changeReference, findReference, useReferenceCollectionsStore } =
  await import("@/studio/references/references-store");
const { sanitizeReferenceCollection } = await import(
  "@/studio/references/sanitize-reference"
);

type NewLink = import("@/studio/references/reference-actions").NewLink;

const youtube = (videoId: string): NewLink => ({
  link: {
    type: "link",
    url: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
  },
  title: `Title ${videoId}`,
  durationMs: 65_000,
});
const VIMEO: NewLink = {
  link: { type: "link", url: "https://vimeo.com/1" },
  title: "vimeo.com/1",
};

// Nobody agreed to Gemini, so links stay waiting. Files do too: nothing
// answers here about ffmpeg.
beforeEach(() => {
  fake.reset();
  useReferenceCollectionsStore.setState({
    presets: [],
    loaded: false,
    lock: null,
  });
  useReadingStore.setState({
    reading: null,
    toolsMissing: false,
    watching: null,
    linksPaused: null,
  });
  useWatchConsentStore.setState({ choice: null });
});

describe("links in a collection", () => {
  test("are added once and wait", async () => {
    const first = await actions.addReferenceLinks({
      collectionId: null,
      links: [youtube(VIDEO_A), youtube(VIDEO_A), VIMEO],
    });
    expect(first.skipped).toBe(1);
    expect(first.added).toMatchObject([
      { title: `Title ${VIDEO_A}`, status: "waiting", durationMs: 65_000 },
      { title: "vimeo.com/1", status: "waiting" },
    ]);
    const second = await actions.addReferenceLinks({
      collectionId: first.collectionId,
      links: [youtube(VIDEO_A), youtube(VIDEO_B)],
    });
    expect(second.skipped).toBe(1);
    expect(second.added).toHaveLength(1);
  });

  test("of an unlisted video are not put in the line", async () => {
    const { added } = await actions.addReferenceLinks({
      collectionId: null,
      links: [{ ...youtube(VIDEO_A), problem: "Unlisted." }],
    });
    expect(added).toMatchObject([{ status: "failed", problem: "Unlisted." }]);
  });

  test("turn into a file, without what Gemini said", async () => {
    const { collectionId, added } = await actions.addReferenceLinks({
      collectionId: null,
      links: [youtube(VIDEO_A), youtube(VIDEO_B)],
    });
    const [{ id }, other] = added;
    await changeReference(collectionId, id, (reference) => ({
      ...reference,
      status: "ready",
      measurement: videoOf("sample").measurement,
    }));
    await actions.addFileToLink(collectionId, id, "C:/videos/a.mp4");
    const reference = findReference(collectionId, id);
    expect(reference).toMatchObject({
      title: `Title ${VIDEO_A}`,
      source: { type: "file", path: "C:/videos/a.mp4" },
      status: "waiting",
    });
    expect(reference?.measurement).toBeUndefined();
    await expect(
      actions.addFileToLink(collectionId, other.id, "c:\\videos\\a.mp4")
    ).rejects.toThrow("in the collection already");
    expect(findReference(collectionId, other.id)?.source.type).toBe("link");
  });

  test("of another site only wait for their file", () => {
    const failed = { ...waitingLink("a", VIDEO_A), status: "failed" as const };
    expect(actions.needsFile(failed)).toBe(false);
    expect(actions.canRetry(failed)).toBe(true);
    const other = { ...failed, source: VIMEO.link };
    expect(actions.needsFile(other)).toBe(true);
    expect(actions.canRetry(other)).toBe(false);
  });
});

describe("saved links", () => {
  const readSource = (source: unknown) =>
    sanitizeReferenceCollection({
      references: [{ ...waitingLink("a", VIDEO_A), source }],
    })?.references[0]?.source;

  test("are read again as the video they name", () => {
    expect(
      readSource({
        type: "link",
        url: `https://youtu.be/${VIDEO_A}`,
        videoId: "something else",
      })
    ).toEqual(youtube(VIDEO_A).link);
    expect(readSource(VIMEO.link)).toEqual(VIMEO.link);
  });

  test("are dropped when they are no web address of a video", () => {
    for (const url of ["file:///c/a.mp4", "https://youtube.com/@name", 7]) {
      expect(readSource({ type: "link", url })).toBeUndefined();
    }
  });
});
