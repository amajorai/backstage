import { describe, expect, test } from "bun:test";
import {
  CAPTIONS,
  LAYOUT,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import {
  buildEditStyle,
  NothingMeasuredError,
} from "@/studio/presets/edit-style/build";
import { sanitizeEditStyle } from "@/studio/presets/edit-style/sanitize";

describe("buildEditStyle", () => {
  test("makes every part from videos that agree, and says where it was seen", () => {
    const style = buildEditStyle("liked", [
      videoOf("a"),
      videoOf("b", { pace: { cutsPerMinute: 24, hookCuts: 3 } }),
      videoOf("c", { pace: { cutsPerMinute: 30, hookCuts: 3 } }),
    ]);
    expect(style.collectionId).toBe("liked");
    expect(style.pace?.value).toEqual({
      cutsPerMinute: 24,
      hookCuts: 3,
      maxSilenceMs: 600,
      punchIn: 1.15,
    });
    expect(style.pace?.evidence[1]).toEqual({
      text: "24 cuts a minute in Video b",
      referenceId: "b",
      atMs: 1200,
      frame: "0001.jpg",
    });
    expect(style.captions?.value).toMatchObject({
      position: "middle",
      size: 0.08,
      maxWordsPerLine: 3,
      highlight: "color",
      highlightColor: "#ffe600",
      uppercase: true,
      font: "montserrat",
      plateOpacity: 0,
    });
    expect(style.captions?.value.strokeWidth).toBeGreaterThan(0);
    expect(style.layout?.value).toMatchObject({
      frame: {
        aspect: "9:16",
        background: { type: "color", color: "#101010" },
        padding: 0,
        shadow: 0,
      },
      keepCamera: true,
      keepCursor: true,
    });
    expect(style.titles?.value).toMatchObject({
      openingTitle: true,
      openingTitleMs: 2500,
      uppercase: true,
      look: { x: 0.5, y: 0.3, style: { fontSize: 0.1, color: "#ffe600" } },
    });
  });

  test("takes the zooms of the usual kind and the middle loudness", () => {
    const style = buildEditStyle("liked", [
      videoOf("a", { zooms: {}, loudness: -14 }),
      videoOf("b", { zooms: {}, loudness: -15 }),
      videoOf("c", {
        zooms: { kind: "slow", strength: 1.1, durationMs: 4000 },
        loudness: -22,
      }),
    ]);
    expect(style.zooms?.value).toEqual({ scale: 1.4, easeMs: 400 });
    expect(style.zooms?.evidence).toHaveLength(3);
    expect(style.sound?.value).toEqual({ loudness: -15 });
    expect(style.sound?.evidence[0].text).toBe("-14 LUFS in Video a");
  });

  test("leaves out zooms that may not be any, and sound nobody measured", () => {
    const style = buildEditStyle("liked", [
      videoOf("a", { zooms: null }),
      videoOf("b"),
    ]);
    expect(style.zooms ?? null).toBeNull();
    expect(style.sound ?? null).toBeNull();
  });

  test("keeps the numbers of zooms and sound inside their limits", () => {
    const style = sanitizeEditStyle({
      zooms: { on: true, value: { scale: 9, easeMs: -5 }, changed: true },
      sound: { on: false, value: { loudness: 3 }, changed: "yes" },
    });
    expect(style?.zooms).toEqual({
      on: true,
      value: { scale: 3, easeMs: 0 },
      evidence: [],
      changed: true,
    });
    expect(style?.sound).toEqual({
      on: false,
      value: { loudness: -8 },
      evidence: [],
    });
  });

  test("is the same after it was stored and read", () => {
    const style = buildEditStyle("liked", [videoOf("a"), videoOf("b")]);
    expect(sanitizeEditStyle(JSON.parse(JSON.stringify(style)))).toEqual(style);
  });

  test("leaves out what only one of many videos shows", () => {
    const plain = { captions: null, titles: [] };
    const style = buildEditStyle("liked", [
      videoOf("a"),
      videoOf("b", plain),
      videoOf("c", plain),
    ]);
    expect(style.captions).toBeNull();
    expect(style.titles).toBeNull();
    expect(style.pace).not.toBeNull();
  });

  test("leaves out findings that are a guess, and captions of one scene", () => {
    expect(() =>
      buildEditStyle("liked", [videoOf("a", { confidence: 0.2 })])
    ).toThrow(NothingMeasuredError);
    const style = buildEditStyle("liked", [
      videoOf("a", { captions: { ...CAPTIONS, coverage: 0.1 } }),
    ]);
    expect(style.captions).toBeNull();
  });

  test("keeps every pause when the videos leave long ones in", () => {
    const style = buildEditStyle("liked", [
      videoOf("a", { pace: { longestSilenceMs: 4000 } }),
      videoOf("b", { pace: { longestSilenceMs: null } }),
    ]);
    expect(style.pace?.value.maxSilenceMs).toBeNull();
  });

  test("copies the camera picture when most videos have one", () => {
    const camera = {
      shape: "rounded",
      size: 0.3,
      corner: "top-left",
    } as const;
    const style = buildEditStyle("liked", [
      videoOf("a", { layout: { ...LAYOUT, camera } }),
      videoOf("b", { layout: { ...LAYOUT, camera } }),
      videoOf("c"),
    ]);
    expect(style.layout?.value.camera).toMatchObject(camera);
    expect(style.layout?.value.keepCamera).toBe(false);
  });

  test("puts a title at the side on that side, on its plate", () => {
    const side = {
      x: 0.2,
      y: 0.8,
      opening: false,
      plateColor: "#202020",
    };
    const style = buildEditStyle("liked", [
      videoOf("a", { titles: [side] }),
      videoOf("b", { titles: [side] }),
    ]);
    expect(style.titles?.value.openingTitle).toBe(false);
    expect(style.titles?.value.look).toMatchObject({
      x: 0.06,
      style: { align: "left", background: { color: "#202020" } },
    });
  });

  test("says so when no video has been read", () => {
    expect(() =>
      buildEditStyle("liked", [{ ...videoOf("a"), status: "waiting" }])
    ).toThrow(NothingMeasuredError);
  });
});
