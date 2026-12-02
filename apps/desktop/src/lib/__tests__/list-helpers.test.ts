import { describe, expect, test } from "bun:test";
import { countLabel } from "@/lib/count-label";
import { daysSince, daysUntil, relativeDayLabel } from "@/lib/day-count";
import { GRID_COLUMNS } from "@/lib/grid-columns";
import { toggleId } from "@/lib/id-set";
import { filterByName } from "@/lib/name-filter";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 1, 12);

describe("filterByName", () => {
  const items = [
    { name: "Summer Vlog" },
    { name: "winter" },
    { name: "VLOG 2" },
  ];

  test("matches case-insensitively and ignores surrounding spaces", () => {
    expect(filterByName(items, "  vlog ")).toEqual([
      { name: "Summer Vlog" },
      { name: "VLOG 2" },
    ]);
  });

  test("returns the same array for a blank query", () => {
    expect(filterByName(items, "   ")).toBe(items);
  });
});

describe("toggleId", () => {
  test("adds a missing id and removes a present one without mutating", () => {
    const start = new Set(["a"]);
    expect([...toggleId(start, "b")]).toEqual(["a", "b"]);
    expect([...toggleId(start, "a")]).toEqual([]);
    expect([...start]).toEqual(["a"]);
  });
});

describe("countLabel", () => {
  test("uses the singular only for exactly one", () => {
    expect(countLabel(0, "item")).toBe("0 items");
    expect(countLabel(1, "item")).toBe("1 item");
    expect(countLabel(4, "selected item")).toBe("4 selected items");
  });
});

describe("day counts", () => {
  test("daysSince floors whole days", () => {
    expect(daysSince(NOW - DAY * 2.9, NOW)).toBe(2);
    expect(daysSince(NOW, NOW)).toBe(0);
  });

  test("daysUntil rounds up and stops at zero", () => {
    expect(daysUntil(NOW + DAY * 0.2, NOW)).toBe(1);
    expect(daysUntil(NOW - DAY, NOW)).toBe(0);
  });

  test("relativeDayLabel says Today, Yesterday or N days ago", () => {
    expect(relativeDayLabel(NOW - 1000, NOW)).toBe("Today");
    expect(relativeDayLabel(NOW - DAY * 1.5, NOW)).toBe("Yesterday");
    expect(relativeDayLabel(NOW - DAY * 5, NOW)).toBe("5 days ago");
  });
});

describe("GRID_COLUMNS", () => {
  test("maps every view mode to a grid column class", () => {
    expect(GRID_COLUMNS).toEqual({
      "3": "grid-cols-3",
      "4": "grid-cols-4",
      "5": "grid-cols-5",
      row: "grid-cols-1",
    });
  });
});
