import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import type { VideoReference } from "@/studio/references/types";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { waiting } from "./samples";

const fake = await installFakeTauri();
const { useReferenceCollectionsStore } = await import(
  "@/studio/references/references-store"
);
const { freshStyleOf, refinedWords } = await import(
  "@/studio/references/refine-style"
);

const SAVED_AT = "2027-01-02T00:00:00Z";

const collect = (references: VideoReference[]) =>
  useReferenceCollectionsStore.setState({
    presets: [
      {
        id: "liked",
        name: "Videos I like",
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        value: { references },
      },
    ],
    loaded: true,
    lock: null,
  });

beforeEach(() => fake.reset());
// The store lives as long as the test run: leave it as a new app has it.
afterAll(() =>
  useReferenceCollectionsStore.setState({
    presets: [],
    loaded: false,
    lock: null,
  })
);

describe("what the videos of a style say now", () => {
  test("is read from the videos that are ready", async () => {
    collect([videoOf("a"), videoOf("b"), waiting("c")]);
    const { style, videos } = await freshStyleOf("liked");
    expect(videos).toBe(2);
    expect(style).toEqual(
      buildEditStyle("liked", [videoOf("a"), videoOf("b")])
    );
  });

  test("says in plain words why there is nothing", async () => {
    collect([waiting("a")]);
    await expect(freshStyleOf("liked")).rejects.toThrow("has been read yet");
    await expect(freshStyleOf("other")).rejects.toThrow("is gone");
    await expect(freshStyleOf(null)).rejects.toThrow("is gone");
    collect([videoOf("a", { confidence: 0.1 })]);
    await expect(freshStyleOf("liked")).rejects.toThrow("clear enough");
  });
});

test("an update says what changed and what was kept", () => {
  const style = buildEditStyle("liked", [videoOf("a")]);
  expect(
    refinedWords({ style, updated: ["captions", "zooms"], kept: ["pace"] }, 3)
  ).toEqual({
    title: "Updated: Captions and zooms",
    description: "3 videos read. Kept as you set it: Pace.",
  });
  expect(refinedWords({ style, updated: [], kept: [] }, 1)).toEqual({
    title: "The style already matches its videos",
    description: "1 video read.",
  });
});
