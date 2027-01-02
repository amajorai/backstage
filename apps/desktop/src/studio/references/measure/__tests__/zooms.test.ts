import { describe, expect, test } from "bun:test";
import {
  measureZooms,
  shotsOf,
  type TimedStill,
} from "@/studio/references/measure/zooms";
import { MIN_CONFIDENCE } from "@/studio/references/types";
import { seenFrom } from "./zoomed-pictures";

const MINUTE_MS = 60_000;
const breathe = () => Promise.resolve();

/** A still every `everyMs`; `view` says what it shows at that time. */
const stillsOf = (
  everyMs: number,
  view: (atMs: number) => { seed: number; size: number }
): TimedStill[] => {
  const known = new Map<string, TimedStill["still"]>();
  const stills: TimedStill[] = [];
  for (let atMs = 0; atMs < MINUTE_MS; atMs += everyMs) {
    const { seed, size } = view(atMs);
    const key = `${seed} ${size}`;
    const still = known.get(key) ?? seenFrom(seed, { size });
    known.set(key, still);
    stills.push({ atMs, still });
  }
  return stills;
};

describe("the zooms of a video", () => {
  test("quick punches are counted once for in and out", async () => {
    const starts = [10_100, 25_100, 40_100, 55_100];
    const stills = stillsOf(500, (atMs) => ({
      seed: 1,
      size: starts.some((from) => atMs > from && atMs < from + 3000) ? 1.4 : 1,
    }));
    const zooms = await measureZooms(stills, [], MINUTE_MS, breathe);
    expect(zooms?.value.kind).toBe("quick");
    expect(zooms?.value.zoomsPerMinute).toBeCloseTo(4, 0);
    expect(Math.abs((zooms?.value.strength ?? 0) - 1.4)).toBeLessThan(0.06);
    expect(zooms?.value.durationMs).toBeLessThan(1000);
    expect(zooms?.confidence).toBeGreaterThan(MIN_CONFIDENCE);
    expect(zooms?.moments[0].frame).toBeUndefined();
  });

  test("one zoom alone is left to the eye of the user", async () => {
    const stills = stillsOf(500, (atMs) => ({
      seed: 1,
      size: atMs > 30_100 ? 1.4 : 1,
    }));
    const zooms = await measureZooms(stills, [], MINUTE_MS, breathe);
    expect(zooms).not.toBeNull();
    expect(zooms?.confidence).toBeLessThan(MIN_CONFIDENCE);
  });

  test("a slow push in every shot is a push, not a punch", async () => {
    const SHOT_MS = 10_000;
    const cuts = [1, 2, 3, 4, 5].map((shot) => ({
      atMs: shot * SHOT_MS - 500,
      gradual: false,
    }));
    const stills = stillsOf(1000, (atMs) => ({
      seed: Math.floor((atMs + 500) / SHOT_MS),
      size: Math.exp((((atMs + 500) % SHOT_MS) / 1000) * 0.02),
    }));
    const zooms = await measureZooms(stills, cuts, MINUTE_MS, breathe);
    expect(zooms?.value.kind).toBe("slow");
    expect(zooms?.value.durationMs).toBeGreaterThan(4000);
    expect(Math.abs((zooms?.value.strength ?? 0) - 1.2)).toBeLessThan(0.08);
  });

  test("a still video, a hard cut and too few stills give nothing", async () => {
    const same = stillsOf(500, () => ({ seed: 1, size: 1 }));
    expect(await measureZooms(same, [], MINUTE_MS, breathe)).toBeNull();
    const closer = stillsOf(500, (atMs) => ({
      seed: 1,
      size: atMs >= 30_000 ? 1.4 : 1,
    }));
    const cut = [{ atMs: 29_900, gradual: false }];
    expect(await measureZooms(closer, cut, MINUTE_MS, breathe)).toBeNull();
    expect(
      await measureZooms(closer.slice(58, 64), [], MINUTE_MS, breathe)
    ).toBeNull();
  });
});

test("stills are put in the shot they are from", () => {
  const still = seenFrom(1);
  const at = (times: number[]) => times.map((atMs) => ({ atMs, still }));
  const shots = shotsOf(at([2000, 0, 1000, 3000]), [
    { atMs: 1500, gradual: false },
  ]);
  expect(shots.map((shot) => shot.map(({ atMs }) => atMs))).toEqual([
    [0, 1000],
    [2000, 3000],
  ]);
});
