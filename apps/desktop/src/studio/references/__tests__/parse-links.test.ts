import { describe, expect, test } from "bun:test";
import { VIDEO_A, VIDEO_B } from "@/studio/references/__tests__/samples";
import {
  cleanLink,
  findLinks,
  linkKey,
} from "@/studio/references/links/parse-links";

const CHANNEL = `UC${"x".repeat(22)}`;

const keys = (text: string): string[] => findLinks(text).map(({ key }) => key);

describe("finding links in a text", () => {
  test("knows every way to write the link of a video, once", () => {
    const text = [
      `https://www.youtube.com/watch?v=${VIDEO_A}&t=12s`,
      `https://youtu.be/${VIDEO_A}?si=abc`,
      `https://www.youtube.com/shorts/${VIDEO_A}`,
      `https://m.youtube.com/live/${VIDEO_A}`,
      `youtube.com/embed/${VIDEO_A}`,
    ].join("\n");
    expect(keys(text)).toEqual([`video:${VIDEO_A}`]);
  });

  test("finds links between words, commas and brackets", () => {
    expect(
      keys(
        `I like this (https://youtu.be/${VIDEO_A}), and https://youtu.be/${VIDEO_B}.`
      )
    ).toEqual([`video:${VIDEO_A}`, `video:${VIDEO_B}`]);
    expect(
      keys(`https://youtu.be/${VIDEO_A},https://youtu.be/${VIDEO_B}`)
    ).toEqual([`video:${VIDEO_A}`, `video:${VIDEO_B}`]);
  });

  test("keeps an id that ends in a dash or an underscore", () => {
    expect(
      keys("https://youtu.be/aaaaaaaaaa_ https://youtu.be/aaaaaaaaaa-")
    ).toEqual(["video:aaaaaaaaaa_", "video:aaaaaaaaaa-"]);
  });

  test("tells playlists and channels from videos", () => {
    const found = findLinks(
      [
        "https://www.youtube.com/playlist?list=PL12345",
        "https://www.youtube.com/@Some.Name/videos",
        `https://www.youtube.com/channel/${CHANNEL}`,
        "https://www.youtube.com/c/OldName",
        "https://www.youtube.com/user/older",
      ].join(" ")
    );
    expect(found).toMatchObject([
      { kind: "playlist", playlistId: "PL12345" },
      { kind: "channel", channel: { by: "handle", value: "Some.Name" } },
      { kind: "channel", channel: { by: "id", value: CHANNEL } },
      { kind: "channel", channel: { by: "custom", value: "OldName" } },
      { kind: "channel", channel: { by: "username", value: "older" } },
    ]);
  });

  test("a video opened from a playlist is that video", () => {
    expect(
      keys(`https://www.youtube.com/watch?v=${VIDEO_A}&list=PL12345&index=2`)
    ).toEqual([`video:${VIDEO_A}`]);
  });

  test("keeps links to other sites as they are", () => {
    expect(findLinks("https://vimeo.com/12345")).toEqual([
      {
        kind: "other",
        key: "other:https://vimeo.com/12345",
        url: "https://vimeo.com/12345",
        title: "vimeo.com/12345",
      },
    ]);
    // A page of YouTube that is no video.
    expect(findLinks("https://www.youtube.com/feed/trending")).toMatchObject([
      { kind: "other" },
    ]);
  });

  test("takes nothing else for a link", () => {
    expect(findLinks("no links here, just file:///c/a.mp4 and a.mp4")).toEqual(
      []
    );
  });
});

describe("the saved link", () => {
  test("is short, without a name or password", () => {
    expect(cleanLink(`https://youtu.be/${VIDEO_A}?si=abc`)).toEqual({
      type: "link",
      url: `https://www.youtube.com/watch?v=${VIDEO_A}`,
      videoId: VIDEO_A,
    });
    expect(cleanLink("https://me:secret@vimeo.com/1#t=2")).toEqual({
      type: "link",
      url: "https://vimeo.com/1",
    });
  });

  test("is never a list, a file or a script", () => {
    for (const raw of [
      "https://www.youtube.com/playlist?list=PL12345",
      "https://www.youtube.com/@name",
      "file:///c/a.mp4",
      "javascript:alert(1)",
      "",
    ]) {
      expect(cleanLink(raw)).toBeNull();
    }
  });

  test("has the key the pasted link had", () => {
    for (const raw of [`https://youtu.be/${VIDEO_A}`, "https://vimeo.com/1"]) {
      const link = cleanLink(raw);
      expect(link && linkKey(link)).toBe(keys(raw)[0]);
    }
  });
});
