import { expect, test } from "bun:test";
import { formatStars } from "./use-github-stars";

test("formatStars keeps counts under a thousand as they are", () => {
  expect(formatStars(0)).toBe("0");
  expect(formatStars(4)).toBe("4");
  expect(formatStars(999)).toBe("999");
});

test("formatStars shortens thousands to one decimal", () => {
  expect(formatStars(1240)).toBe("1.2k");
  expect(formatStars(12_860)).toBe("12.9k");
});

test("formatStars drops a trailing zero", () => {
  expect(formatStars(1000)).toBe("1k");
  expect(formatStars(3040)).toBe("3k");
});
