import { describe, expect, test } from "bun:test";
import { isUniformRadius, toRadii, withCornerRadius } from "./corner-radius";

describe("corner radius", () => {
  test("toRadii spreads one radius to four corners", () => {
    expect(toRadii(8)).toEqual([8, 8, 8, 8]);
    expect(toRadii([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
  });

  test("isUniformRadius", () => {
    expect(isUniformRadius(5)).toBe(true);
    expect(isUniformRadius([5, 5, 5, 5])).toBe(true);
    expect(isUniformRadius([5, 5, 5, 6])).toBe(false);
  });

  test("withCornerRadius changes one corner and copies the rest", () => {
    const radii: [number, number, number, number] = [1, 2, 3, 4];
    expect(withCornerRadius(radii, 2, 9)).toEqual([1, 2, 9, 4]);
    expect(radii).toEqual([1, 2, 3, 4]);
    expect(withCornerRadius(6, 0, 0)).toEqual([0, 6, 6, 6]);
  });
});
