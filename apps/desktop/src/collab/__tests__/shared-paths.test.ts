import { describe, expect, test } from "bun:test";
import { sampleEdit } from "@/collab/__tests__/fixtures";
import { convergenceProblems, createSession } from "@/collab/__tests__/peers";
import { changeOn, joinStranger } from "@/collab/__tests__/strangers";
import { isProjectFileName, withSharedPaths } from "@/collab/shared-paths";
import {
  DEFAULT_FRAME_STYLE,
  type MediaAsset,
  type VideoEdit,
} from "@/studio/types";

const OUTSIDE = [
  "\\\\server\\share\\picture.png",
  "//server/share/picture.png",
  "/etc/passwd",
  "C:\\Users\\someone\\picture.png",
  "C:picture.png",
  "../other/picture.png",
  "media/../../picture.png",
  "media/sub/picture.png",
  "media\\picture.png",
  "https://example.com/picture.png",
  "file:///picture.png",
  "picture.png:stream",
  "..",
  ".hidden",
  "",
  "a\nb.png",
];

const withBackground = (path: string): VideoEdit => ({
  ...sampleEdit(),
  frame: {
    ...DEFAULT_FRAME_STYLE,
    background: { type: "image", path, blur: 0 },
  },
});

const asset = (path: string, extra: Partial<MediaAsset> = {}): MediaAsset => ({
  id: "m1",
  kind: "video",
  name: "Intro.mp4",
  path,
  durationMs: 1000,
  importedAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});

describe("isProjectFileName", () => {
  test("takes the names the app gives to files in a project", () => {
    for (const path of [
      "background-0123456789ab-sunset.png",
      "background-0123456789ab-My photo (1).jpg",
      "media/3f2a.mp4",
      "media/3f2a.reversed.mp4",
    ]) {
      expect(isProjectFileName(path)).toBe(true);
    }
  });

  test("refuses every other place", () => {
    for (const path of [...OUTSIDE, null, undefined, 7, {}]) {
      expect(isProjectFileName(path)).toBe(false);
    }
  });
});

describe("withSharedPaths", () => {
  test("a background from elsewhere becomes the default one", () => {
    for (const path of OUTSIDE) {
      expect(withSharedPaths(withBackground(path)).frame.background).toEqual(
        DEFAULT_FRAME_STYLE.background
      );
    }
    const own = withBackground("background-0123456789ab-sunset.png");
    expect(withSharedPaths(own)).toEqual(own);
  });

  test("media from elsewhere is left out, the rest is kept", () => {
    const good = asset("media/m1.mp4", { reversedPath: "media/r.mp4" });
    const edit: VideoEdit = {
      ...sampleEdit(),
      media: [asset("//server/share/m.mp4"), good],
    };
    expect(withSharedPaths(edit).media).toEqual([good]);
  });

  test("the place a file came from and an unsafe reversed copy are removed", () => {
    const edit: VideoEdit = {
      ...sampleEdit(),
      media: [
        asset("media/m1.mp4", {
          originalPath: "/Users/someone/Intro.mp4",
          reversedPath: "//server/share/r.mp4",
        }),
      ],
    };
    expect(withSharedPaths(edit).media).toEqual([asset("media/m1.mp4")]);
  });
});

test("a guest cannot point the others' apps at a file outside the project", () => {
  const session = createSession(1);
  const { host, guests } = session;
  const stranger = joinStranger(session, "stranger");
  stranger.hello();
  const [snapshot] = stranger.ofType("snapshot");
  stranger.say({
    type: "update",
    origin: "stranger",
    bytes: changeOn(snapshot.bytes, 99, (edit) => ({
      ...edit,
      frame: withBackground("\\\\server\\share\\picture.png").frame,
      media: [asset("//server/share/m.mp4")],
    })),
  });
  expect(host.doc.edit.frame.background).toEqual(
    DEFAULT_FRAME_STYLE.background
  );
  expect(host.doc.edit.media).toEqual([]);
  expect(guests[0].doc.edit).toEqual(host.doc.edit);
  expect(convergenceProblems([host, ...guests])).toEqual([]);
});
