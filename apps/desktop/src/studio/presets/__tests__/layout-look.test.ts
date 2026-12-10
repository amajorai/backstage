import { describe, expect, test } from "bun:test";
import {
  builtInCaptionStylePresets,
  builtInLayoutPresets,
} from "@/studio/presets/built-in-presets";
import {
  applyCaptionStyle,
  CAPTION_STYLE_KEYS,
  captureCaptionStyle,
  describeCaptionStyle,
  pickCaptionStyle,
  sanitizeCaptionStyle,
} from "@/studio/presets/caption-style";
import {
  applyLayoutLook,
  captureLayoutLook,
  type LayoutLook,
  sanitizeLayoutLook,
  withBackground,
} from "@/studio/presets/layout-look";
import {
  describeLayoutLook,
  layoutSwatchGeometry,
  swatchBackground,
} from "@/studio/presets/layout-swatch";
import {
  createDefaultEdit,
  DEFAULT_CAPTION_SETTINGS,
  type VideoEdit,
} from "@/studio/types";

/** An edit with a look of its own and some content a preset must not touch. */
const styledEdit = (): VideoEdit => {
  const edit = createDefaultEdit(10_000);
  return {
    ...edit,
    frame: {
      aspect: "9:16",
      background: { type: "image", path: "/pictures/desk.jpg", blur: 2 },
      padding: 0.1,
      radius: 0.2,
      shadow: 0.3,
    },
    camera: {
      show: true,
      shape: "rounded",
      size: 0.3,
      corner: "top-left",
      position: { x: 0.25, y: 0.75 },
      mirror: false,
      scaleDuringZoom: 0.6,
    },
    cursor: {
      show: false,
      size: 2,
      smoothing: 0.2,
      style: "circle",
      clickEffect: false,
      hideWhenIdleMs: 1500,
    },
    zooms: [
      {
        id: "z",
        start: 1000,
        end: 2000,
        scale: 2,
        focus: { mode: "cursor" },
        origin: "manual",
      },
    ],
    captions: { ...edit.captions, enabled: true },
  };
};

describe("layout looks", () => {
  test("capture takes the frame, camera and cursor, as copies", () => {
    const edit = styledEdit();
    const look = captureLayoutLook(edit);
    expect(look).toEqual({
      frame: edit.frame,
      camera: edit.camera,
      cursor: edit.cursor,
    });
    expect(look.frame.background).not.toBe(edit.frame.background);
    expect(look.camera.position).not.toBe(edit.camera.position);
  });

  test("a camera position cleared with undefined is not captured", () => {
    const edit = styledEdit();
    const look = captureLayoutLook({
      ...edit,
      camera: { ...edit.camera, position: undefined },
    });
    expect("position" in look.camera).toBe(false);
  });

  test("apply gives a second video the whole look and keeps its content", () => {
    const look = captureLayoutLook(styledEdit());
    const other = createDefaultEdit(30_000);
    const applied = applyLayoutLook(other, look);
    expect(captureLayoutLook(applied)).toEqual(look);
    expect(applied.clips).toBe(other.clips);
    expect(applied.zooms).toBe(other.zooms);
    expect(applied.captions).toBe(other.captions);
    expect(applied.audio).toBe(other.audio);
    expect(other.frame.aspect).toBe("auto");
  });

  test("a look without a camera position puts the bubble back in its corner", () => {
    const look = captureLayoutLook(createDefaultEdit(1000));
    const applied = applyLayoutLook(styledEdit(), look);
    expect(applied.camera.position).toBeUndefined();
    expect(applied.camera.corner).toBe("bottom-right");
  });

  test("withBackground swaps only the background", () => {
    const look = captureLayoutLook(styledEdit());
    const swapped = withBackground(look, { type: "color", color: "#112233" });
    expect(swapped.frame.background).toEqual({
      type: "color",
      color: "#112233",
    });
    expect(swapped.frame.padding).toBe(look.frame.padding);
    expect(look.frame.background.type).toBe("image");
  });
});

describe("sanitizeLayoutLook", () => {
  test("keeps a valid look as it is", () => {
    const look = captureLayoutLook(styledEdit());
    expect(sanitizeLayoutLook(JSON.parse(JSON.stringify(look)))).toEqual(look);
  });

  test("rejects values that are not a look", () => {
    for (const value of [null, "look", 4, [], {}, { frame: "x" }]) {
      expect(sanitizeLayoutLook(value)).toBeNull();
    }
  });

  test("clamps numbers and replaces damaged parts with defaults", () => {
    const look = sanitizeLayoutLook({
      frame: {
        aspect: "7:3",
        background: {
          type: "gradient",
          from: "red",
          to: "#00ff00",
          angle: 900,
        },
        padding: 3,
        radius: -1,
        shadow: "dark",
      },
      camera: {
        show: "yes",
        shape: "star",
        size: 2,
        position: { x: 4, y: -1 },
        scaleDuringZoom: 0,
      },
      cursor: { size: 99, smoothing: Number.NaN, hideWhenIdleMs: 1234.6 },
    }) as LayoutLook;
    expect(look.frame).toEqual({
      aspect: "auto",
      background: {
        type: "gradient",
        from: "#000000",
        to: "#00ff00",
        angle: 360,
      },
      padding: 0.4,
      radius: 0,
      shadow: 0.6,
    });
    expect(look.camera).toMatchObject({
      show: true,
      shape: "circle",
      size: 0.5,
      position: { x: 1, y: 0 },
      scaleDuringZoom: 0.5,
    });
    expect(look.cursor).toMatchObject({
      size: 4,
      smoothing: 0.5,
      hideWhenIdleMs: 1235,
    });
  });

  test("an image background without a path falls back to the default", () => {
    const look = sanitizeLayoutLook({
      frame: { background: { type: "image", path: "" } },
    });
    expect(look?.frame.background.type).toBe("gradient");
    expect(look?.camera.position).toBeUndefined();
  });
});

describe("caption styles", () => {
  test("capture and apply move only the style, never enabled or word fixes", () => {
    const source = createDefaultEdit(1000);
    source.captions = {
      ...source.captions,
      position: "top",
      size: 0.09,
      maxWordsPerLine: 3,
      reveal: "build",
      entrance: "pop",
      highlight: "spoken",
      font: "anton",
      textColor: "#facc15",
    };
    const style = captureCaptionStyle(source);
    expect(style).toEqual({
      ...pickCaptionStyle(DEFAULT_CAPTION_SETTINGS),
      position: "top",
      size: 0.09,
      maxWordsPerLine: 3,
      reveal: "build",
      entrance: "pop",
      highlight: "spoken",
      font: "anton",
      textColor: "#facc15",
    });
    expect(Object.keys(style).sort()).toEqual([...CAPTION_STYLE_KEYS].sort());

    const target = createDefaultEdit(1000);
    target.captions = {
      ...target.captions,
      enabled: true,
      wordFixes: { "0:100": "Backstage" },
    };
    const applied = applyCaptionStyle(target, style);
    expect(applied.captions).toEqual({
      ...style,
      enabled: true,
      wordFixes: { "0:100": "Backstage" },
    });
    expect(applied.clips).toBe(target.clips);
  });

  test("sanitize uses the Captions section limits", () => {
    expect(
      sanitizeCaptionStyle({
        position: "left",
        size: 5,
        maxWordsPerLine: 2.6,
        reveal: "sideways",
        activeScale: 3,
        textColor: "red",
      })
    ).toEqual({
      ...pickCaptionStyle(DEFAULT_CAPTION_SETTINGS),
      position: "bottom",
      size: 0.12,
      maxWordsPerLine: 3,
      activeScale: 1.5,
    });
    expect(sanitizeCaptionStyle("big")).toBeNull();
  });

  test("a version 1 style (three fields) reads the classic look for the rest", () => {
    expect(
      sanitizeCaptionStyle({ position: "top", size: 0.06, maxWordsPerLine: 4 })
    ).toEqual({
      ...pickCaptionStyle(DEFAULT_CAPTION_SETTINGS),
      position: "top",
      size: 0.06,
      maxWordsPerLine: 4,
    });
  });

  test("describe reads like the Captions section", () => {
    const classic = pickCaptionStyle(DEFAULT_CAPTION_SETTINGS);
    expect(
      describeCaptionStyle({
        ...classic,
        position: "middle",
        size: 0.09,
        maxWordsPerLine: 1,
      })
    ).toBe("Whole line, middle, size 9%, 1 word");
    expect(
      describeCaptionStyle({
        ...classic,
        reveal: "build",
        entrance: "rise",
        highlight: "color",
        maxWordsPerLine: 4,
      })
    ).toBe("Word by word, rise, word highlight, bottom, size 5%, 4 words");
    expect(
      describeCaptionStyle({ ...classic, reveal: "word", entrance: "pop" })
    ).toBe("One word, pop, bottom, size 5%");
  });
});

describe("built-in presets", () => {
  test("every built-in layout and caption style is complete and valid", () => {
    for (const preset of builtInLayoutPresets()) {
      expect(sanitizeLayoutLook(preset.value)).toEqual(preset.value);
    }
    for (const preset of builtInCaptionStylePresets()) {
      expect(sanitizeCaptionStyle(preset.value)).toEqual(preset.value);
    }
    const ids = [
      ...builtInLayoutPresets(),
      ...builtInCaptionStylePresets(),
    ].map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("layout swatch", () => {
  test("fits the output aspect into the swatch box", () => {
    const look = captureLayoutLook(styledEdit());
    const tall = layoutSwatchGeometry(look, 52, 34);
    expect(tall.height).toBe(34);
    expect(tall.width).toBeCloseTo((34 * 9) / 16, 0);
    const wide = layoutSwatchGeometry(
      { ...look, frame: { ...look.frame, aspect: "16:9" } },
      52,
      34
    );
    expect(wide.width).toBeLessThanOrEqual(52);
    expect(wide.height).toBeLessThanOrEqual(34);
  });

  test("padding insets the video; no background means a full frame", () => {
    const look = captureLayoutLook(createDefaultEdit(1000));
    const framed = layoutSwatchGeometry(look, 52, 34);
    expect(framed.video.x).toBeGreaterThan(0);
    expect(framed.shadow).toBe(look.frame.shadow);
    const bare = layoutSwatchGeometry(
      withBackground(look, { type: "none" }),
      52,
      34
    );
    expect(bare.video.x).toBe(0);
    expect(bare.video.width).toBe(bare.width);
    expect(bare.shadow).toBe(0);
  });

  test("the camera bubble follows its position, or is absent when hidden", () => {
    const look = captureLayoutLook(styledEdit());
    const geometry = layoutSwatchGeometry(look, 52, 34);
    const camera = geometry.camera;
    expect(camera).not.toBeNull();
    const centreX = (camera?.x ?? 0) + (camera?.width ?? 0) / 2;
    expect(centreX / geometry.width).toBeCloseTo(0.25, 1);
    const hidden = layoutSwatchGeometry(
      { ...look, camera: { ...look.camera, show: false } },
      52,
      34
    );
    expect(hidden.camera).toBeNull();
  });

  test("backgrounds and descriptions", () => {
    expect(
      swatchBackground(
        { type: "gradient", from: "#000", to: "#fff", angle: 90 },
        null
      )
    ).toBe("linear-gradient(90deg, #000, #fff)");
    expect(swatchBackground({ type: "color", color: "#123456" }, null)).toBe(
      "#123456"
    );
    expect(
      swatchBackground({ type: "image", path: "/a.png", blur: 0 }, "asset://a")
    ).toContain('url("asset://a")');
    expect(describeLayoutLook(captureLayoutLook(styledEdit()))).toBe(
      "9:16, image, rounded camera"
    );
  });
});
