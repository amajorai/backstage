import { describe, expect, test } from "bun:test";
import { nextSliderValue, pointerToPercent } from "./slider-math";

const key = (k: string, shiftKey = false) => ({ key: k, shiftKey });

describe("nextSliderValue", () => {
  test("Home and End jump to the ends", () => {
    expect(nextSliderValue(key("Home"), 40, 1, "horizontal")).toBe(0);
    expect(nextSliderValue(key("End"), 40, 1, "vertical")).toBe(100);
  });

  test("arrows move one step, Shift and Page keys move ten", () => {
    expect(nextSliderValue(key("ArrowRight"), 40, 2, "horizontal")).toBe(42);
    expect(nextSliderValue(key("ArrowLeft", true), 40, 2, "horizontal")).toBe(
      20
    );
    expect(nextSliderValue(key("PageDown"), 40, 1, "horizontal")).toBe(50);
    expect(nextSliderValue(key("PageUp"), 40, 1, "horizontal")).toBe(30);
  });

  test("vertical sliders decrease with ArrowUp and increase with ArrowLeft", () => {
    expect(nextSliderValue(key("ArrowUp"), 40, 1, "vertical")).toBe(39);
    expect(nextSliderValue(key("ArrowLeft"), 40, 1, "vertical")).toBe(41);
    expect(nextSliderValue(key("ArrowUp"), 40, 1, "horizontal")).toBe(41);
  });

  test("clamps to 0..100 and ignores other keys", () => {
    expect(nextSliderValue(key("PageDown"), 95, 1, "horizontal")).toBe(100);
    expect(nextSliderValue(key("ArrowLeft"), 0, 1, "horizontal")).toBe(0);
    expect(nextSliderValue(key("a"), 40, 1, "horizontal")).toBeNull();
  });
});

describe("pointerToPercent", () => {
  const rect = { left: 10, top: 20, width: 200, height: 100 };

  test("measures along the orientation axis", () => {
    expect(
      pointerToPercent({ clientX: 60, clientY: 0 }, rect, "horizontal")
    ).toBe(25);
    expect(
      pointerToPercent({ clientX: 0, clientY: 45 }, rect, "vertical")
    ).toBe(25);
  });

  test("clamps outside the rect", () => {
    expect(
      pointerToPercent({ clientX: -50, clientY: 0 }, rect, "horizontal")
    ).toBe(0);
    expect(
      pointerToPercent({ clientX: 0, clientY: 500 }, rect, "vertical")
    ).toBe(100);
  });
});
