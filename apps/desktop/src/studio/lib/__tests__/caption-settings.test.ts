import { describe, expect, test } from "bun:test";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { type CaptionSettings, DEFAULT_CAPTION_SETTINGS } from "@/studio/types";

describe("sanitizeCaptionSettings", () => {
  test("keeps valid settings as they are", () => {
    const valid: CaptionSettings = {
      enabled: true,
      position: "middle",
      size: 0.07,
      maxWordsPerLine: 4,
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

  test("a missing or damaged field gets its default, unknown keys stay", () => {
    expect(sanitizeCaptionSettings(undefined)).toEqual(
      DEFAULT_CAPTION_SETTINGS
    );
    const damaged = {
      enabled: "yes",
      position: "left",
      size: Number.NaN,
      maxWordsPerLine: Number.POSITIVE_INFINITY,
      font: "Inter",
    } as unknown as CaptionSettings;
    expect(sanitizeCaptionSettings(damaged)).toEqual({
      ...DEFAULT_CAPTION_SETTINGS,
      font: "Inter",
    } as CaptionSettings);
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
      enabled: true,
      position: "top",
      size: 1,
      maxWordsPerLine: 0.2,
    });
    expect(sanitizeCaptionSettings(once)).toEqual(once);
  });
});
