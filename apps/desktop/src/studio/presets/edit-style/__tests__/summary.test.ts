import { describe, expect, test } from "bun:test";
import {
  middleColor,
  vote,
  weightedMedian,
} from "@/studio/presets/edit-style/summary";

const even = <T>(value: T, weight = 1) => ({ value, weight });

describe("weightedMedian", () => {
  test("one far-off video does not move it", () => {
    expect(weightedMedian([even(20), even(22), even(90)])).toBe(22);
  });

  test("takes the mean between two halves", () => {
    expect(weightedMedian([even(10), even(20)])).toBe(15);
  });

  test("a surer measurement counts for more", () => {
    expect(weightedMedian([even(10, 3), even(20, 1)])).toBe(10);
  });
});

describe("vote", () => {
  test("adds the weights, and the first one wins a tie", () => {
    expect(vote([even("a", 0.9), even("b", 0.5), even("b", 0.5)])).toBe("b");
    expect(vote([even("a"), even("b")])).toBe("a");
  });
});

describe("middleColor", () => {
  test("gives a colour that was there, never a mix", () => {
    expect(
      middleColor([even("#ff0000"), even("#fe0000"), even("#0000ff")], "#fff")
    ).toBe("#fe0000");
  });

  test("falls back when there is none", () => {
    expect(middleColor([], "#123456")).toBe("#123456");
  });
});
