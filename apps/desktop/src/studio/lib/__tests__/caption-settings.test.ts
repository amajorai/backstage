import { describe, expect, test } from "bun:test";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { type CaptionSettings, DEFAULT_CAPTION_SETTINGS } from "@/studio/types";

describe("sanitizeCaptionSettings", () => {
  test("keeps valid settings as they are", () => {
    const valid: CaptionSettings = {
      ...DEFAULT_CAPTION_SETTINGS,
      enabled: true,
      position: "middle",
      size: 0.07,
      maxWordsPerLine: 4,
      reveal: "build",
      entrance: "bounce",
      entranceMs: 300,
      highlight: "box",
      activeScale: 1.2,
      upcomingOpacity: 0.4,
      font: "montserrat",
      weight: 900,
      uppercase: true,
      textColor: "#fefefe",
      highlightColor: "#7c3aed",
      strokeColor: "#101010",
      strokeWidth: 0.1,
      shadow: 0.5,
      plateColor: "#ffffff",
      plateOpacity: 0,
    };
    expect(sanitizeCaptionSettings(valid)).toEqual(valid);
  });

  test("clamps size and words per line, and rounds words", () => {
    expect(
      sanitizeCaptionSettings({
        ...DEFAULT_CAPTION_SETTINGS,
        size: 0.5,
        maxWordsPerLine: 7.6,
      })
    ).toMatchObject({ size: 0.12, maxWordsPerLine: 8 });
    expect(
      sanitizeCaptionSettings({
        ...DEFAULT_CAPTION_SETTINGS,
        size: 0,
        maxWordsPerLine: -3,
      })
    ).toMatchObject({ size: 0.02, maxWordsPerLine: 1 });
  });

  test("clamps the look and rounds the entrance and the weight", () => {
    expect(
      sanitizeCaptionSettings({
        ...DEFAULT_CAPTION_SETTINGS,
        entranceMs: 5000.4,
        activeScale: 0.5,
        upcomingOpacity: 2,
        weight: 649,
        strokeWidth: 1,
        shadow: -1,
        plateOpacity: 1.5,
      })
    ).toMatchObject({
      entranceMs: 800,
      activeScale: 1,
      upcomingOpacity: 1,
      weight: 600,
      strokeWidth: 0.2,
      shadow: 0,
      plateOpacity: 1,
    });
    expect(
      sanitizeCaptionSettings({ ...DEFAULT_CAPTION_SETTINGS, weight: 20 })
        .weight
    ).toBe(100);
  });

  test("colours are lower case #rrggbb; anything else is the default", () => {
    const settings = sanitizeCaptionSettings({
      ...DEFAULT_CAPTION_SETTINGS,
      textColor: "#ABC",
      highlightColor: "#22D3EE",
      strokeColor: "black",
      plateColor: "#12345",
    });
    expect(settings).toMatchObject({
      textColor: "#aabbcc",
      highlightColor: "#22d3ee",
      strokeColor: DEFAULT_CAPTION_SETTINGS.strokeColor,
      plateColor: DEFAULT_CAPTION_SETTINGS.plateColor,
    });
  });

  test("a missing or damaged field gets its default, unknown keys stay", () => {
    expect(sanitizeCaptionSettings(undefined)).toEqual(
      DEFAULT_CAPTION_SETTINGS
    );
    const damaged = {
      enabled: "yes",
      position: "left",
      size: Number.NaN,
      maxWordsPerLine: Number.POSITIVE_INFINITY,
      reveal: "sideways",
      entrance: 3,
      highlight: null,
      font: "Comic Sans",
      uppercase: "yes",
      weight: Number.NaN,
      futureField: "kept",
    } as unknown as CaptionSettings;
    expect(sanitizeCaptionSettings(damaged)).toEqual({
      ...DEFAULT_CAPTION_SETTINGS,
      futureField: "kept",
    } as CaptionSettings);
  });

  test("settings from before styles read the classic look", () => {
    const old = {
      enabled: true,
      position: "top",
      size: 0.06,
      maxWordsPerLine: 5,
    } as CaptionSettings;
    expect(sanitizeCaptionSettings(old)).toEqual({
      ...DEFAULT_CAPTION_SETTINGS,
      ...old,
    });
  });

  test("keeps valid word fixes, drops broken ones, adds none", () => {
    expect(
      sanitizeCaptionSettings({
        ...DEFAULT_CAPTION_SETTINGS,
        wordFixes: { "100:400": " Hi ", nope: "x", "500:900": "" },
      })
    ).toEqual({ ...DEFAULT_CAPTION_SETTINGS, wordFixes: { "100:400": "Hi" } });
    expect(
      "wordFixes" in sanitizeCaptionSettings(DEFAULT_CAPTION_SETTINGS)
    ).toBe(false);
    const broken = {
      ...DEFAULT_CAPTION_SETTINGS,
      wordFixes: ["Hi"],
    } as unknown as CaptionSettings;
    expect("wordFixes" in sanitizeCaptionSettings(broken)).toBe(false);
  });

  test("is idempotent", () => {
    const once = sanitizeCaptionSettings({
      ...DEFAULT_CAPTION_SETTINGS,
      enabled: true,
      position: "top",
      size: 1,
      maxWordsPerLine: 0.2,
      weight: 451,
      textColor: "#FFF",
    });
    expect(sanitizeCaptionSettings(once)).toEqual(once);
  });
});
