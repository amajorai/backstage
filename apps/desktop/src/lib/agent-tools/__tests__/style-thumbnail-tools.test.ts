import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { ToolOutcome } from "@/lib/agent-tools/types";
import type { ShapeLayer } from "@/stores/use-editor-store";
import {
  THUMBNAIL,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import type { PictureSource } from "@/studio/references/thumbnail-picture";
import { installFakeTauri } from "@/test-support/fake-tauri";

await installFakeTauri();
const { createThumbnailHandlers } = await import(
  "@/lib/agent-tools/style-thumbnail-tool"
);
const { partsFromArgs, styleFromArgs } = await import(
  "@/lib/agent-tools/style-tool-args"
);
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);
const { findReference, useReferenceCollectionsStore } = await import(
  "@/studio/references/references-store"
);

type ThumbnailToolHost =
  import("@/lib/agent-tools/style-thumbnail-tool").ThumbnailToolHost;

const SAVED_AT = "2027-01-02T00:00:00Z";
const SIDE = 64;
const saved = { createdAt: SAVED_AT, updatedAt: SAVED_AT };

/** A white picture. */
const white = (): ImageData => ({
  data: new Uint8ClampedArray(SIDE * SIDE * 4).fill(255),
  width: SIDE,
  height: SIDE,
  colorSpace: "srgb",
});

const page: ShapeLayer = {
  id: "page",
  name: "Background",
  type: "shape",
  shapeType: "rect",
  visible: true,
  locked: true,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  width: 1280,
  height: 720,
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
};

const setup = ({ image = true } = {}) => {
  const opened: PictureSource[] = [];
  const steps: string[] = [];
  const editor = {
    layers: [page],
    canvasWidth: 1280,
    canvasHeight: 720,
    pushHistory: (label?: string) => {
      steps.push(label ?? "");
    },
    updateLayersMap: () => {
      steps.push("changed");
    },
  };
  const host: ThumbnailToolHost = {
    activeImage: () => (image ? { projectId: "open", editor } : null),
    draw: () => Promise.resolve(white()),
    picture: {
      open: (source) => {
        opened.push(source);
        return Promise.resolve({
          image: white(),
          cutOut: () => Promise.reject(new Error("no model here")),
        });
      },
      findText: () => Promise.resolve([]),
    },
  };
  const handlers = createThumbnailHandlers(host);
  const measure = async (path?: string): Promise<ToolOutcome> =>
    handlers.backstage_measure_reference_thumbnail({
      collectionId: "liked",
      referenceId: "a",
      ...(path === undefined ? {} : { path }),
    });
  const apply = async (
    args: Record<string, unknown> = {}
  ): Promise<ToolOutcome> =>
    handlers.backstage_apply_thumbnail_style({ styleId: "look", ...args });
  return { apply, measure, opened, steps };
};

const textOf = (outcome: ToolOutcome): string =>
  JSON.stringify(outcome.content);

const styleOf = (thumbnail: EditStyle["thumbnail"]): void =>
  useEditStylesStore.setState({
    presets: [
      {
        id: "look",
        name: "Look",
        ...saved,
        value: {
          pace: null,
          captions: null,
          layout: null,
          titles: null,
          collectionId: null,
          thumbnail,
        },
      },
    ],
    loaded: true,
    lock: null,
  });

beforeEach(() => {
  styleOf({
    on: true,
    value: {
      colour: {
        brightness: 0.1,
        contrast: 0.5,
        saturation: 0.5,
        warmth: 0,
        palette: ["#101828"],
      },
      text: null,
      subject: null,
    },
    evidence: [],
  });
  useReferenceCollectionsStore.setState({
    presets: [
      {
        id: "liked",
        name: "Liked",
        ...saved,
        value: { references: [videoOf("a")] },
      },
    ],
    loaded: true,
    lock: null,
  });
});

// The stores live as long as the test run: leave them as a new app has them.
afterAll(() => {
  const empty = { presets: [], loaded: false, lock: null };
  useEditStylesStore.setState(empty);
  useReferenceCollectionsStore.setState(empty);
});

describe("measuring a thumbnail", () => {
  test("takes a picture of this computer and keeps what it found", async () => {
    const { measure, opened } = setup();
    const outcome = await measure("C:/pictures/cover.png");
    expect(outcome.isError).toBeFalsy();
    expect(opened).toEqual([
      { from: "picture", path: "C:/pictures/cover.png" },
    ]);
    expect(findReference("liked", "a")?.thumbnail).toBeDefined();
    // Without the model the rest is still measured.
    expect(textOf(outcome)).toContain("could not be looked for");
  });

  test("opens no network path and no other file", async () => {
    const { measure, opened } = setup();
    for (const path of [
      "//server/share/cover.png",
      "\\\\server\\share\\cover.png",
      "C:/notes/keys.txt",
    ]) {
      expect((await measure(path)).isError).toBe(true);
    }
    expect(opened).toEqual([]);
  });

  test("needs a picture for a video that is a file", async () => {
    const outcome = await setup().measure();
    expect(outcome.isError).toBe(true);
    expect(textOf(outcome)).toContain("Give the path of a picture");
  });
});

describe("a style on the open image", () => {
  test("shows the changes without making them", async () => {
    const { apply, steps } = setup();
    const outcome = await apply({ previewOnly: true });
    expect(outcome.structuredContent).toMatchObject({
      projectId: "open",
      applied: false,
      changes: [{ before: "#ffffff", after: "#101828" }],
    });
    expect(steps).toEqual([]);
  });

  test("applies them as one undo step", async () => {
    const { apply, steps } = setup();
    const outcome = await apply();
    expect(outcome.structuredContent).toMatchObject({ applied: true });
    expect(steps).toEqual(["Thumbnail Style", "changed"]);
  });

  test("says what is missing", async () => {
    const { apply, steps } = setup();
    expect((await apply({ styleId: "gone" })).isError).toBe(true);
    expect((await apply({ projectId: "other" })).isError).toBe(true);
    expect(textOf(await setup({ image: false }).apply())).toContain(
      "No image project is open"
    );
    styleOf(null);
    expect(textOf(await apply())).toContain("has no thumbnail part");
    expect(steps).toEqual([]);
  });
});

describe("the thumbnail part an agent asks for", () => {
  const made = (thumbnail: Record<string, unknown>, now?: EditStyle) =>
    styleFromArgs({ thumbnail }, now);

  test("starts from the defaults and keeps the limits", () => {
    const style = made({ brightness: 0.2, text: { words: 90 } });
    expect(style?.thumbnail).toMatchObject({
      on: true,
      changed: true,
      value: {
        colour: { brightness: 0.2, contrast: 0.5 },
        text: { words: 30 },
        subject: null,
      },
    });
  });

  test("changes only what was given, and takes pieces out", () => {
    const first = made({
      text: { words: 3, strokeColor: "#000000" },
      subject: { x: 0.7 },
    });
    const style = made(
      { text: { strokeColor: "none" }, hasSubject: false },
      first ?? undefined
    );
    expect(style?.thumbnail?.value).toMatchObject({
      text: { words: 3, strokeColor: null },
      subject: null,
    });
  });

  test("is taken from another style, but never put on a video", () => {
    const named = ["thumbnail", "pace"];
    expect(partsFromArgs({ takeParts: named }, "takeParts")).toEqual([
      "pace",
      "thumbnail",
    ]);
    expect(partsFromArgs({ parts: named })).toEqual(["pace"]);
  });

  test("the sample of the other tests is a valid part", () => {
    const { colour, subject, text } = THUMBNAIL;
    const style = made({ ...colour, text, subject });
    expect(style?.thumbnail?.value.colour).toEqual(colour);
    expect(style?.thumbnail?.value.subject).toEqual(subject);
  });
});
