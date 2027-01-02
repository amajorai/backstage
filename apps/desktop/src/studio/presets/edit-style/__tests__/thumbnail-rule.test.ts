import { describe, expect, test } from "bun:test";
import type { ImageLayer, Layer, TextLayer } from "@/stores/use-editor-store";
import { THUMBNAIL } from "@/studio/presets/edit-style/__tests__/samples";
import {
  applyThumbnailPreview,
  previewThumbnailStyle,
  type ThumbnailEditor,
} from "@/studio/presets/edit-style/thumbnail-preview";
import {
  planThumbnail,
  type ThumbnailPicture,
} from "@/studio/presets/edit-style/thumbnail-rule";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";

const WIDTH = 1280;
const HEIGHT = 720;

const BASE = {
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const textLayer = (changes: Partial<TextLayer> = {}): TextLayer => ({
  ...BASE,
  id: "title",
  name: "Title",
  type: "text",
  text: "Ship it",
  x: 600,
  y: 500,
  width: 300,
  fontSize: 72,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "#000000",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...changes,
});

const photo = (changes: Partial<ImageLayer> = {}): ImageLayer => ({
  ...BASE,
  id: "photo",
  name: "Photo",
  type: "image",
  dataUrl: "data:image/png;base64,",
  width: WIDTH,
  height: HEIGHT,
  cornerRadius: 0,
  ...changes,
});

const page: Layer = {
  ...BASE,
  id: "page",
  name: "Background",
  type: "shape",
  shapeType: "rect",
  locked: true,
  width: WIDTH,
  height: HEIGHT,
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
};

const rule: ThumbnailRule = {
  colour: THUMBNAIL.colour,
  text: THUMBNAIL.text,
  subject: null,
};

const pictureOf = (
  layers: Layer[],
  look: Partial<ThumbnailPicture["look"]> = {}
): ThumbnailPicture => ({
  layers,
  width: WIDTH,
  height: HEIGHT,
  look: { ...THUMBNAIL.colour, ...look },
});

const applied = (layers: Layer[], changes: Record<string, Partial<Layer>>) =>
  layers.map((layer) => ({ ...layer, ...changes[layer.id] }) as Layer);

describe("planThumbnail: words", () => {
  test("gives the headline the look, size and place of the style", () => {
    const { changes, lines } = planThumbnail(
      pictureOf([photo(), textLayer()]),
      rule
    );
    expect(Object.keys(changes)).toEqual(["title"]);
    expect(changes.title).toMatchObject({
      fill: "#ffd600",
      stroke: "#000000",
      fontStyle: "bold",
      textTransform: "uppercase",
      fontSize: 144,
      width: 600,
    });
    expect(lines.map(({ label }) => label)).toEqual([
      "Colour of the words",
      "Outline",
      "Letters",
      "Capitals",
      "Size of the largest words",
      "Centre of the words",
    ]);
    expect(lines[0]).toEqual({
      label: "Colour of the words",
      before: "#ffffff",
      after: "#ffd600",
    });
  });

  test("changes nothing the second time", () => {
    const layers: Layer[] = [photo(), textLayer()];
    const first = planThumbnail(pictureOf(layers), rule);
    const again = planThumbnail(
      pictureOf(applied(layers, first.changes)),
      rule
    );
    expect(again.lines).toEqual([]);
    expect(again.changes).toEqual({});
  });

  test("moves small words along and leaves their colours", () => {
    const small = textLayer({
      id: "small",
      text: "part two",
      y: 620,
      fontSize: 24,
      fill: "#00ff00",
    });
    const { changes } = planThumbnail(
      pictureOf([photo(), textLayer(), small]),
      rule
    );
    expect(changes.small).toMatchObject({ fontSize: 48 });
    expect(changes.small).not.toHaveProperty("fill");
  });

  test("keeps the block inside the picture", () => {
    const { changes } = planThumbnail(
      pictureOf([photo(), textLayer({ width: 1000 })]),
      rule
    );
    const { x = 0, width = 0 } = changes.title as Partial<TextLayer>;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(WIDTH);
  });

  test("leaves locked and hidden words alone", () => {
    const { changes, lines } = planThumbnail(
      pictureOf([
        photo(),
        textLayer({ locked: true }),
        textLayer({ id: "hidden", visible: false }),
      ]),
      rule
    );
    expect(changes).toEqual({});
    expect(lines).toEqual([]);
  });

  test("never removes words, it says so", () => {
    const { changes, notes } = planThumbnail(
      pictureOf([photo(), textLayer()]),
      { ...rule, text: null }
    );
    expect(changes).toEqual({});
    expect(notes).toEqual([
      "Thumbnails in this style have no words. Yours stay.",
    ]);
  });
});

describe("planThumbnail: light", () => {
  const noText = { ...rule, text: null };

  test("brings a large photo to the light of the style", () => {
    const { changes, lines } = planThumbnail(
      pictureOf([photo()], { brightness: 0.6, saturation: 0.3 }),
      noText
    );
    expect(changes.photo).toMatchObject({
      adjustments: { brightness: -20, contrast: 0, saturation: 60, hue: 0 },
    });
    expect(lines).toEqual([
      { label: "Brightness", before: "0", after: "-20" },
      { label: "Colour strength", before: "0", after: "+60" },
    ]);
  });

  test("never goes further than a photo can take", () => {
    const { changes } = planThumbnail(
      pictureOf([photo()], { brightness: 1, contrast: 0.1 }),
      noText
    );
    expect(changes.photo).toMatchObject({
      adjustments: { brightness: -40, contrast: 40 },
    });
  });

  test("leaves a small picture and a picture that fits alone", () => {
    expect(planThumbnail(pictureOf([photo()]), noText).changes).toEqual({});
    expect(
      planThumbnail(
        pictureOf([photo({ width: 200, height: 200 })], { brightness: 1 }),
        noText
      ).changes
    ).toEqual({});
  });

  test("colours a plain page only when no photo is on it", () => {
    const plain = planThumbnail(pictureOf([page]), noText);
    expect(plain.changes).toEqual({ page: { fill: "#101828" } });
    expect(planThumbnail(pictureOf([page, photo()]), noText).changes).toEqual(
      {}
    );
  });
});

describe("apply", () => {
  const drawn = () =>
    Promise.resolve({
      data: new Uint8ClampedArray(4 * 4 * 4).fill(255),
      width: 4,
      height: 4,
    });

  const editorWith = (layers: Layer[]) => {
    const calls: string[] = [];
    const editor: ThumbnailEditor = {
      layers,
      canvasWidth: WIDTH,
      canvasHeight: HEIGHT,
      pushHistory: (label) => {
        calls.push(`undo step: ${label}`);
      },
      updateLayersMap: (changes) => {
        calls.push(`changes: ${Object.keys(changes).join(", ")}`);
      },
    };
    return { calls, editor };
  };

  test("is one undo step, after a look that changes nothing", async () => {
    const { calls, editor } = editorWith([page, textLayer()]);
    const preview = await previewThumbnailStyle(editor, rule, drawn);
    expect(calls).toEqual([]);
    applyThumbnailPreview(editor, preview);
    expect(calls).toEqual([
      "undo step: Thumbnail Style",
      "changes: page, title",
    ]);
  });

  test("adds no undo step without changes", async () => {
    const { calls, editor } = editorWith([]);
    applyThumbnailPreview(
      editor,
      await previewThumbnailStyle(editor, rule, drawn)
    );
    expect(calls).toEqual([]);
  });

  test("refuses a plan for a picture that changed since", async () => {
    const { calls, editor } = editorWith([page]);
    const preview = await previewThumbnailStyle(editor, rule, drawn);
    expect(() =>
      applyThumbnailPreview({ ...editor, layers: [textLayer()] }, preview)
    ).toThrow("changed in the meantime");
    expect(calls).toEqual([]);
  });
});
