import { describe, expect, test } from "bun:test";
import {
  AUTO_TIME_ZONE,
  createTimeZoneWatcher,
  findTimeZones,
  formatDayInTimeZone,
  formatInTimeZone,
  isSameDayInTimeZone,
  isTimeZone,
  listTimeZones,
  pickedTimeZone,
  timeZoneLabel,
  timeZoneOffset,
} from "@/lib/time-zone";

// 01:30 on 2 July in Singapore, still 1 July in New York.
const MOMENT = Date.UTC(2026, 6, 1, 17, 30);

describe("the picked zone", () => {
  test("Auto and a zone this computer does not know give none", () => {
    expect(pickedTimeZone(AUTO_TIME_ZONE)).toBeNull();
    expect(pickedTimeZone("Mars/Olympus")).toBeNull();
    expect(pickedTimeZone("Asia/Tokyo")).toBe("Asia/Tokyo");
  });

  test("a zone is checked by asking the computer", () => {
    expect(isTimeZone("Europe/Warsaw")).toBe(true);
    expect(isTimeZone("")).toBe(false);
  });
});

describe("a moment in a zone", () => {
  test("has that zone's day and time", () => {
    const day = { day: "numeric", month: "short" } as const;
    expect(formatInTimeZone(MOMENT, "Asia/Singapore", day, "en-US")).toBe(
      "Jul 2"
    );
    expect(formatInTimeZone(MOMENT, "America/New_York", day, "en-US")).toBe(
      "Jul 1"
    );
    expect(formatDayInTimeZone(MOMENT, "Asia/Singapore")).not.toBe(
      formatDayInTimeZone(MOMENT, "America/New_York")
    );
  });

  test("two moments share a day in one zone and not in another", () => {
    const a = new Date(MOMENT);
    const b = new Date(MOMENT - 3 * 3_600_000);
    expect(isSameDayInTimeZone(a, b, "America/New_York")).toBe(true);
    expect(isSameDayInTimeZone(a, b, "Asia/Singapore")).toBe(false);
  });

  test("the offset follows summer time", () => {
    expect(timeZoneOffset("America/New_York", new Date(MOMENT))).toBe("GMT-4");
    expect(timeZoneOffset("America/New_York", new Date("2026-12-01"))).toBe(
      "GMT-5"
    );
    expect(timeZoneOffset("Mars/Olympus")).toBe("");
  });
});

describe("the list", () => {
  const zones = listTimeZones(["Asia/Singapore"]);

  test("has each zone once, UTC too, with a name for people", () => {
    const names = zones.map(({ zone }) => zone);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("UTC");
    expect(names).toContain("Asia/Singapore");
    expect(timeZoneLabel("America/New_York")).toBe("America/New York");
    expect(timeZoneLabel("Asia/Calcutta")).toBe("Asia/Kolkata");
  });

  test("is found by city and by offset", () => {
    const find = (query: string) =>
      findTimeZones(zones, query).map(({ zone }) => zone);
    expect(find("new york")).toContain("America/New_York");
    expect(find("utc+8")).toContain("Asia/Singapore");
    expect(find("gmt+8 singa")).toEqual(["Asia/Singapore"]);
    expect(find("  ")).toHaveLength(zones.length);
    expect(find("olympus")).toEqual([]);
  });
});

describe("the computer's zone", () => {
  test("is read again when the window gets the focus or is shown", () => {
    const saved = { document: globalThis.document, window: globalThis.window };
    const page = new EventTarget();
    const view = new EventTarget();
    Object.assign(globalThis, { document: page, window: view });
    try {
      let zone = "Asia/Singapore";
      let changes = 0;
      const watcher = createTimeZoneWatcher(() => zone);
      const stop = watcher.subscribe(() => {
        changes += 1;
      });
      const atStart = changes;

      zone = "Asia/Tokyo";
      expect(watcher.read()).toBe("Asia/Singapore");
      view.dispatchEvent(new Event("focus"));
      expect(watcher.read()).toBe("Asia/Tokyo");
      expect(changes).toBe(atStart + 1);

      zone = "Europe/Warsaw";
      page.dispatchEvent(new Event("visibilitychange"));
      expect(watcher.read()).toBe("Europe/Warsaw");

      stop();
      zone = "UTC";
      view.dispatchEvent(new Event("focus"));
      expect(watcher.read()).toBe("Europe/Warsaw");
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
