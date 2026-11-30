import { describe, expect, test } from "bun:test";
import {
  DEFAULT_ADJUSTMENTS,
  type LayerAdjustments,
} from "@/stores/use-editor-store";
import { hasNoAdjustments } from "./adjustments";

describe("hasNoAdjustments", () => {
  test("defaults, with or without sharpen, change nothing", () => {
    expect(hasNoAdjustments({ ...DEFAULT_ADJUSTMENTS })).toBe(true);
    const { sharpen: _sharpen, ...withoutSharpen } = DEFAULT_ADJUSTMENTS;
    // Layers saved before sharpen existed have no sharpen value.
    expect(hasNoAdjustments(withoutSharpen as LayerAdjustments)).toBe(true);
  });

  test("any slider or toggle away from its default counts", () => {
    expect(hasNoAdjustments({ ...DEFAULT_ADJUSTMENTS, hue: 5 })).toBe(false);
    expect(hasNoAdjustments({ ...DEFAULT_ADJUSTMENTS, sharpen: 0.1 })).toBe(
      false
    );
    expect(hasNoAdjustments({ ...DEFAULT_ADJUSTMENTS, sepia: true })).toBe(
      false
    );
  });
});
