import { describe, expect, test } from "bun:test";
import {
  clipOutputDuration,
  clipOutputStart,
  MIN_CLIP_SOURCE_MS,
  normalizeClips,
  outputDuration,
  outputToSource,
  removeOutputRange,
  setClipSpeed,
  sourceRangeToOutputRanges,
  sourceToOutput,
  sourceToOutputSnapped,
  splitAtOutput,
  trimClipEnd,
  trimClipStart,
} from "@/studio/lib/timeline";
import { type Clip, MAX_CLIP_SPEED, MIN_CLIP_SPEED } from "@/studio/types";

// Property checks over random timelines. The generator has a fixed seed, so
// every run checks the same 300 timelines and a failure is reproducible.

/** mulberry32: small, fast, deterministic. */
const createRandom = (seed: number) => {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const SPEEDS = [0.25, 0.5, 1, 1, 1, 1.5, 2, 4, 8];

interface Timeline {
  clips: Clip[];
  sourceDurationMs: number;
}

const randomTimeline = (random: () => number, index: number): Timeline => {
  const sourceDurationMs = 1000 + Math.floor(random() * 600_000);
  const count = 1 + Math.floor(random() * 6);
  const raw: Clip[] = [];
  for (let i = 0; i < count; i++) {
    const a = Math.floor(random() * sourceDurationMs);
    const b = Math.floor(random() * sourceDurationMs);
    raw.push({
      id: `t${index}-c${i}`,
      sourceStart: Math.min(a, b),
      sourceEnd: Math.max(a, b),
      speed: SPEEDS[Math.floor(random() * SPEEDS.length)],
    });
  }
  let clips = normalizeClips(raw, sourceDurationMs);
  if (clips.length === 0) {
    clips = [
      {
        id: `t${index}-all`,
        sourceStart: 0,
        sourceEnd: sourceDurationMs,
        speed: 1,
      },
    ];
  }
  return { clips, sourceDurationMs };
};

const timelines = (() => {
  const random = createRandom(20_261_130);
  const list: Timeline[] = [];
  for (let i = 0; i < 300; i++) {
    list.push(randomTimeline(random, i));
  }
  return list;
})();

/** Clips are sorted, inside the source, apart, and long enough. */
const expectValidClips = (clips: readonly Clip[], sourceDurationMs: number) => {
  let cursor = 0;
  for (const clip of clips) {
    expect(clip.sourceStart).toBeGreaterThanOrEqual(cursor - 1e-9);
    expect(clip.sourceEnd - clip.sourceStart).toBeGreaterThanOrEqual(
      MIN_CLIP_SOURCE_MS - 1e-9
    );
    expect(clip.sourceEnd).toBeLessThanOrEqual(sourceDurationMs + 1e-9);
    cursor = clip.sourceEnd;
  }
};

let idCounter = 0;
const createId = (): string => {
  idCounter += 1;
  return `id-${idCounter}`;
};

describe("timeline properties (seeded)", () => {
  test("normalized clips are always valid", () => {
    for (const { clips, sourceDurationMs } of timelines) {
      expectValidClips(clips, sourceDurationMs);
    }
  });

  test("output to source and back returns the same output time", () => {
    const random = createRandom(7);
    for (const { clips } of timelines) {
      const duration = outputDuration(clips);
      for (let i = 0; i < 20; i++) {
        const outputMs = random() * duration;
        const position = outputToSource(clips, outputMs);
        expect(position).not.toBeNull();
        const back = sourceToOutput(clips, position?.sourceMs ?? Number.NaN);
        expect(back).not.toBeNull();
        expect(Math.abs((back ?? 0) - outputMs)).toBeLessThan(1e-6);
      }
    }
  });

  test("source time never runs backwards while output time moves forward", () => {
    for (const { clips } of timelines) {
      const duration = outputDuration(clips);
      let previous = Number.NEGATIVE_INFINITY;
      for (let step = 0; step <= 200; step++) {
        const sourceMs =
          outputToSource(clips, (duration * step) / 200)?.sourceMs ?? 0;
        expect(sourceMs).toBeGreaterThanOrEqual(previous);
        previous = sourceMs;
      }
    }
  });

  test("the snapped output time equals the exact one wherever that exists", () => {
    const random = createRandom(11);
    for (const { clips, sourceDurationMs } of timelines) {
      for (let i = 0; i < 20; i++) {
        const sourceMs = random() * sourceDurationMs;
        const exact = sourceToOutput(clips, sourceMs);
        const snapped = sourceToOutputSnapped(clips, sourceMs);
        if (exact !== null) {
          expect(snapped).toBeCloseTo(exact, 6);
        }
        expect(snapped).toBeGreaterThanOrEqual(0);
        expect(snapped).toBeLessThanOrEqual(outputDuration(clips) + 1e-6);
      }
    }
  });

  test("each clip starts in output time where the previous ones end", () => {
    for (const { clips } of timelines) {
      for (let i = 0; i < clips.length; i++) {
        const start = clipOutputStart(clips, i);
        expect(outputToSource(clips, start + 1e-6)?.clipIndex).toBe(i);
      }
      expect(clipOutputStart(clips, clips.length + 5)).toBeCloseTo(
        outputDuration(clips),
        6
      );
    }
  });

  test("a split keeps the length and the clips valid", () => {
    const random = createRandom(13);
    for (const { clips, sourceDurationMs } of timelines) {
      const duration = outputDuration(clips);
      const result = splitAtOutput(clips, random() * duration, createId);
      expect(outputDuration(result)).toBeCloseTo(duration, 6);
      expect(result.length - clips.length).toBeLessThanOrEqual(1);
      expectValidClips(result, sourceDurationMs);
      expect(new Set(result.map((c) => c.id)).size).toBe(result.length);
    }
  });

  test("a cut never grows the video and only keeps moments that were kept before", () => {
    const random = createRandom(17);
    for (const { clips, sourceDurationMs } of timelines) {
      const duration = outputDuration(clips);
      const a = random() * duration;
      const b = random() * duration;
      const result = removeOutputRange(clips, a, b, createId);
      expect(outputDuration(result)).toBeLessThanOrEqual(duration + 1e-6);
      expect(result.length).toBeGreaterThan(0);
      expectValidClips(result, sourceDurationMs);
      for (const kept of result) {
        const inside = clips.some(
          (old) =>
            kept.sourceStart >= old.sourceStart - 1e-6 &&
            kept.sourceEnd <= old.sourceEnd + 1e-6 &&
            kept.speed === old.speed
        );
        expect(inside).toBe(true);
      }
    }
  });

  test("output spans of a source range add up to its kept part", () => {
    const random = createRandom(19);
    for (const { clips, sourceDurationMs } of timelines) {
      const a = random() * sourceDurationMs;
      const b = a + random() * (sourceDurationMs - a);
      const spans = sourceRangeToOutputRanges(clips, a, b);
      let expected = 0;
      for (const clip of clips) {
        const overlap =
          Math.min(b, clip.sourceEnd) - Math.max(a, clip.sourceStart);
        if (overlap > 0) {
          expected += overlap / clip.speed;
        }
      }
      const total = spans.reduce((sum, span) => sum + span.end - span.start, 0);
      expect(total).toBeCloseTo(expected, 6);
      for (let i = 1; i < spans.length; i++) {
        expect(spans[i].start).toBeGreaterThanOrEqual(spans[i - 1].end - 1e-6);
      }
    }
  });
});

describe("timeline edge cases", () => {
  test("a ten hour recording maps its last millisecond exactly", () => {
    const tenHours = 10 * 60 * 60 * 1000;
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: tenHours / 2, speed: 1 },
      { id: "b", sourceStart: tenHours / 2, sourceEnd: tenHours, speed: 4 },
    ];
    const duration = outputDuration(clips);
    expect(duration).toBe(tenHours / 2 + tenHours / 8);
    expect(outputToSource(clips, duration - 1)?.sourceMs).toBe(tenHours - 4);
    expect(sourceToOutput(clips, tenHours)).toBe(duration);
  });

  test("the exact end of the video shows the last frame of the last clip", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 100, sourceEnd: 600, speed: 1 },
      { id: "b", sourceStart: 900, sourceEnd: 1900, speed: 2 },
    ];
    const end = outputToSource(clips, outputDuration(clips));
    expect(end).toMatchObject({ clipIndex: 1, sourceMs: 1900 });
  });

  test("a zero length clip adds no output time", () => {
    const zero: Clip = { id: "z", sourceStart: 500, sourceEnd: 500, speed: 1 };
    expect(clipOutputDuration(zero)).toBe(0);
    expect(normalizeClips([zero], 1000)).toEqual([]);
  });

  test("normalize turns a NaN speed into real time and clamps the source", () => {
    const result = normalizeClips(
      [{ id: "a", sourceStart: -200, sourceEnd: 5000, speed: Number.NaN }],
      1000
    );
    expect(result).toEqual([
      { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
    ]);
  });

  test("a cut with its ends swapped is the same cut", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 2 },
    ];
    let n = 0;
    const ids = () => {
      n += 1;
      return `x${n}`;
    };
    const forward = removeOutputRange(clips, 200, 400, ids);
    n = 0;
    const backward = removeOutputRange(clips, 400, 200, ids);
    expect(backward).toEqual(forward);
    // At 2x, output 200 to 400 is source 400 to 800.
    expect(forward.map((c) => [c.sourceStart, c.sourceEnd])).toEqual([
      [0, 400],
      [800, 2000],
    ]);
  });

  test("a cut that leaves only a sliver of a clip drops the sliver", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
    ];
    const result = removeOutputRange(clips, 20, 990, createId);
    expect(result).toEqual(clips);
  });

  test("a trim of the first clip cannot go before the start of the source", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 300, sourceEnd: 1000, speed: 1 },
    ];
    expect(trimClipStart(clips, "a", -1000)[0].sourceStart).toBe(0);
    expect(trimClipEnd(clips, "missing", 10, 1000)).toEqual(clips);
  });

  // Regression: NaN passed through clamp and was stored, so the output
  // duration and the export frame count became NaN.
  test("setClipSpeed with NaN keeps the old speed", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 2 },
    ];
    const result = setClipSpeed(clips, "a", Number.NaN);
    expect(result[0].speed).toBe(2);
    expect(outputDuration(result)).toBe(500);
  });

  test("setClipSpeed clamps an infinite speed to the legal range", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 1000, speed: 1 },
    ];
    expect(setClipSpeed(clips, "a", Number.POSITIVE_INFINITY)[0].speed).toBe(
      MAX_CLIP_SPEED
    );
    expect(setClipSpeed(clips, "a", Number.NEGATIVE_INFINITY)[0].speed).toBe(
      MIN_CLIP_SPEED
    );
  });

  test("trimClipStart and trimClipEnd with NaN keep the old edge", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 100, sourceEnd: 1000, speed: 1 },
    ];
    expect(trimClipStart(clips, "a", Number.NaN)[0].sourceStart).toBe(100);
    expect(trimClipEnd(clips, "a", Number.NaN, 2000)[0].sourceEnd).toBe(1000);
    expect(outputDuration(trimClipStart(clips, "a", Number.NaN))).toBe(900);
  });

  test("trimClipStart and trimClipEnd clamp an infinite edge", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 100, sourceEnd: 1000, speed: 1 },
    ];
    expect(
      trimClipStart(clips, "a", Number.NEGATIVE_INFINITY)[0].sourceStart
    ).toBe(0);
    expect(
      trimClipEnd(clips, "a", Number.POSITIVE_INFINITY, 2000)[0].sourceEnd
    ).toBe(2000);
  });
});
