import { describe, expect, test } from "bun:test";
import { clampQuestionIndex } from "./question-header";

describe("clampQuestionIndex", () => {
  test("keeps an index inside the range", () => {
    expect(clampQuestionIndex(2, 3)).toBe(2);
  });

  test("clamps below 1 and above the total", () => {
    expect(clampQuestionIndex(0, 3)).toBe(1);
    expect(clampQuestionIndex(5, 3)).toBe(3);
  });

  test("returns 1 when there are no questions", () => {
    expect(clampQuestionIndex(1, 0)).toBe(1);
  });
});
