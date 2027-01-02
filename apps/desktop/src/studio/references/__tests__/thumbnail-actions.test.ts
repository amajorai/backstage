import { beforeEach, describe, expect, test } from "bun:test";
import {
  VIDEO_A,
  waiting,
  waitingLink,
} from "@/studio/references/__tests__/samples";
import type { PictureSource } from "@/studio/references/thumbnail-picture";
import type { VideoReference } from "@/studio/references/types";
import { installFakeTauri } from "@/test-support/fake-tauri";

await installFakeTauri();
const {
  measureNewLinkPictures,
  measureReferenceThumbnail,
  removeThumbnail,
  useThumbnailStore,
} = await import("@/studio/references/thumbnail-actions");
const { findReference, useReferenceCollectionsStore } = await import(
  "@/studio/references/references-store"
);

const SIDE = 64;

/** A blue picture; only the right half is left when cut out. */
const picture = (cut: boolean): ImageData => {
  const data = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let pixel = 0; pixel < SIDE * SIDE; pixel += 1) {
    const right = pixel % SIDE >= SIDE / 2;
    data.set([20, 30, 200, cut && !right ? 0 : 255], pixel * 4);
  }
  return { data, width: SIDE, height: SIDE, colorSpace: "srgb" };
};

const toolsOf = (cutOut: () => Promise<ImageData>) => {
  const opened: PictureSource[] = [];
  return {
    opened,
    open: (source: PictureSource) => {
      opened.push(source);
      return Promise.resolve({ image: picture(false), cutOut });
    },
    findText: () => Promise.resolve([]),
  };
};

const cutting = () => toolsOf(() => Promise.resolve(picture(true)));

const store = (references: VideoReference[]) =>
  useReferenceCollectionsStore.setState({
    presets: [
      {
        id: "liked",
        name: "Liked",
        createdAt: "2027-01-02T00:00:00Z",
        updatedAt: "2027-01-02T00:00:00Z",
        value: { references },
      },
    ],
    loaded: true,
    lock: null,
  });

const saved = (id: string) => findReference("liked", id)?.thumbnail;

beforeEach(() => {
  store([waitingLink("link", VIDEO_A), waiting("file")]);
});

describe("measuring a thumbnail", () => {
  test("takes the picture of the link and saves what it found", async () => {
    const tools = cutting();
    const { thumbnail, subjectLooked } = await measureReferenceThumbnail(
      { collectionId: "liked", referenceId: "link", subject: true },
      tools
    );
    expect(tools.opened).toEqual([{ from: "link", videoId: VIDEO_A }]);
    expect(subjectLooked).toBe(true);
    expect(thumbnail.found.value.subject?.x).toBeCloseTo(0.75, 1);
    expect(thumbnail.found.value.text).toBeNull();
    expect(saved("link")).toEqual(thumbnail);
    expect(JSON.stringify(saved("link"))).not.toContain("data:");
    expect(useThumbnailStore.getState().measuring.size).toBe(0);
  });

  test("takes a picture of the user, also for a file", async () => {
    const tools = cutting();
    await measureReferenceThumbnail(
      {
        collectionId: "liked",
        referenceId: "file",
        path: "C:/a.png",
        subject: false,
      },
      tools
    );
    expect(tools.opened).toEqual([{ from: "picture", path: "C:/a.png" }]);
    expect(saved("file")?.from).toBe("picture");
    expect(saved("file")?.found.value.subject).toBeUndefined();
  });

  test("keeps the rest when the subject cannot be looked for", async () => {
    const { subjectLooked } = await measureReferenceThumbnail(
      { collectionId: "liked", referenceId: "link", subject: true },
      toolsOf(() => Promise.reject(new Error("offline")))
    );
    expect(subjectLooked).toBe(false);
    expect(saved("link")?.found.value.colour.brightness).toBeGreaterThan(0);
  });

  test("says what is missing", async () => {
    await expect(
      measureReferenceThumbnail(
        { collectionId: "liked", referenceId: "file", subject: false },
        cutting()
      )
    ).rejects.toThrow("Choose a picture");
    expect(useThumbnailStore.getState().measuring.size).toBe(0);
  });
});

describe("links that were just added", () => {
  test("are measured without a subject, and a failure is left out", async () => {
    const links = [waitingLink("link", VIDEO_A), waiting("file")];
    await measureNewLinkPictures("liked", links, cutting());
    expect(saved("link")?.found.value.subject).toBeUndefined();
    expect(saved("link")).toBeDefined();
    expect(saved("file")).toBeUndefined();

    store(links);
    await measureNewLinkPictures("liked", links, {
      ...cutting(),
      open: () => Promise.reject(new Error("no such picture")),
    });
    expect(saved("link")).toBeUndefined();
  });
});

test("a thumbnail can be forgotten", async () => {
  await measureReferenceThumbnail(
    { collectionId: "liked", referenceId: "link", subject: false },
    cutting()
  );
  await removeThumbnail("liked", "link");
  expect(saved("link")).toBeUndefined();
  expect(findReference("liked", "link")?.title).toBeTruthy();
});
