import { describe, expect, test } from "bun:test";
import {
  getCurrentSeason,
  getSeasonDisplayEmoji,
  SEASONS,
} from "@/components/snow-flakes";

/** A local date, as the app reads the user's own calendar day. */
const on = (month: number, day: number, year = 2027) =>
  new Date(year, month - 1, day, 12);

const seasonOn = (month: number, day: number) =>
  getCurrentSeason(on(month, day))?.id ?? null;

describe("getCurrentSeason", () => {
  test("New Year's runs from 31 December to 2 January", () => {
    expect(seasonOn(12, 31)).toBe("new_year");
    expect(seasonOn(1, 1)).toBe("new_year");
    expect(seasonOn(1, 2)).toBe("new_year");
    expect(seasonOn(1, 3)).toBeNull();
  });

  test("Christmas is the rest of December", () => {
    expect(seasonOn(12, 1)).toBe("christmas");
    expect(seasonOn(12, 30)).toBe("christmas");
  });

  test("Chinese New Year runs from 20 January to 18 February", () => {
    expect(seasonOn(1, 19)).toBeNull();
    expect(seasonOn(1, 20)).toBe("cny");
    expect(seasonOn(2, 1)).toBe("cny");
    expect(seasonOn(2, 13)).toBe("cny");
    expect(seasonOn(2, 15)).toBe("cny");
    expect(seasonOn(2, 18)).toBe("cny");
    expect(seasonOn(2, 19)).toBeNull();
  });

  test("regression: Valentine's Day shows on 14 February, inside the Chinese New Year window", () => {
    expect(seasonOn(2, 14)).toBe("valentine");
    const active = SEASONS.filter((s) => s.isActive(on(2, 14)));
    expect(active.map((s) => s.id)).toEqual(["valentine"]);
  });

  test("Valentine's Day is only 14 February", () => {
    const valentine = SEASONS.find((s) => s.id === "valentine");
    expect(valentine?.isActive(on(2, 13))).toBe(false);
    expect(valentine?.isActive(on(2, 14))).toBe(true);
    expect(valentine?.isActive(on(2, 15))).toBe(false);
  });

  test("Valentine's Day is picked on some day of February", () => {
    const february = Array.from({ length: 28 }, (_, i) => seasonOn(2, i + 1));
    expect(february).toContain("valentine");
  });

  test("St. Patrick's Day wins over the Easter window on 17 March", () => {
    expect(seasonOn(3, 16)).toBe("easter");
    expect(seasonOn(3, 17)).toBe("st_patrick");
    expect(seasonOn(3, 18)).toBe("easter");
  });

  test("Easter runs from 15 March to 25 April", () => {
    expect(seasonOn(3, 14)).toBeNull();
    expect(seasonOn(3, 15)).toBe("easter");
    expect(seasonOn(4, 25)).toBe("easter");
    expect(seasonOn(4, 26)).toBeNull();
  });

  test("Halloween is all of October", () => {
    expect(seasonOn(9, 30)).toBeNull();
    expect(seasonOn(10, 1)).toBe("halloween");
    expect(seasonOn(10, 31)).toBe("halloween");
    expect(seasonOn(11, 1)).toBeNull();
  });

  test("a summer day has no season", () => {
    expect(seasonOn(7, 15)).toBeNull();
  });
});

describe("getSeasonDisplayEmoji", () => {
  const season = (id: string) => {
    const found = SEASONS.find((s) => s.id === id);
    if (!found) {
      throw new Error(`no season ${id}`);
    }
    return found;
  };

  test("uses the display emoji when the particles are not emoji", () => {
    expect(getSeasonDisplayEmoji(season("christmas"))).toBe("❄️");
  });

  test("otherwise the first particle emoji, or the only one", () => {
    expect(getSeasonDisplayEmoji(season("new_year"))).toBe("🥳");
    expect(getSeasonDisplayEmoji(season("halloween"))).toBe("🎃");
  });

  test("every season has a distinct id and something to show", () => {
    const ids = SEASONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SEASONS) {
      expect(getSeasonDisplayEmoji(s).length).toBeGreaterThan(0);
    }
  });
});
