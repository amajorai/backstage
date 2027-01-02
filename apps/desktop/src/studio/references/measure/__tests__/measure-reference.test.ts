import { describe, expect, test } from "bun:test";
import type { RawReference } from "@/studio/lib/native-reference";
import { measureReference } from "@/studio/references/measure";
import type { Rgb } from "@/studio/references/measure/pixels";
import type { TextBox } from "@/studio/references/text-finder";
import { createImage, drawWords, hexDistance, scene } from "./synthetic";

// A video of 40 seconds: a cut every five, captions with the spoken word in
// yellow, a title on a red plate from 2 to 5 s, and a channel name.
const DURATION = 40_000;
const SHOT = 5000;
const PHRASE = 1500;
const VERBS = ["OPEN", "CUT", "ADD", "PICK", "WRITE", "CHECK", "SHARE"];
const KINDS = ["EVERY", "LONG", "YOUR", "SOME", "BRIGHT"];
const THINGS = ["EDITOR", "PAUSES", "CAMERA", "COLOUR", "TITLE", "CLICK"];
/** Three words, never the same two times in this video. */
const phraseAt = (index: number): string =>
  [VERBS, KINDS, THINGS].map((words) => words[index % words.length]).join(" ");
const WHITE: Rgb = [255, 255, 255];
const YELLOW: Rgb = [255, 214, 0];
const RED: Rgb = [200, 30, 40];
const SLOW = 120_000;

const run = (burst: number, fromMs: number, step: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    atMs: fromMs + index * step,
    name: `f_${burst}_${fromMs + index * step}.jpg`,
    burst,
  }));

const RAW: RawReference = {
  durationMs: DURATION,
  width: 1920,
  height: 1080,
  fps: 30,
  hasAudio: true,
  scenes: [5, 10, 15, 20, 25, 30, 35].map((second) => ({
    atMs: second * 1000,
    score: 0.45,
    around: 0.01,
  })),
  frames: [
    ...run(0, 500, 1000, 40),
    ...run(1, 11_000, 125, 12),
    ...run(2, 26_000, 125, 12),
  ],
  silences: [],
  loudness: { integrated: -14.2, range: 5.1 },
};

interface Fake {
  loadFrame: (name: string) => Promise<ImageData>;
  findText: (image: ImageData) => Promise<TextBox[]>;
  calls: () => number;
}

/** The video as stills, and a text finder that knows what was drawn. */
const fakeVideo = ({ withText = true } = {}): Fake => {
  const drawn = new WeakMap<object, TextBox[]>();
  let calls = 0;
  const drawAt = (atMs: number) => {
    const image = createImage(
      scene(Math.floor(atMs / SHOT) * 3 + 1, { shift: atMs / 8000 })
    );
    const boxes: TextBox[] = [];
    if (withText) {
      const text = phraseAt(Math.floor(atMs / PHRASE));
      const word = Math.floor((atMs % PHRASE) / 500);
      boxes.push(
        drawWords(image, {
          text,
          x: 0.5,
          y: 0.86,
          em: 26,
          colour: WHITE,
          bold: true,
          mark: { word, colour: YELLOW, box: false },
        }),
        drawWords(image, {
          text: "ACME TV",
          x: 0.9,
          y: 0.06,
          em: 18,
          colour: WHITE,
        })
      );
      if (atMs >= 2000 && atMs < 5000) {
        boxes.push(
          drawWords(image, {
            text: "THREE FAST TIPS",
            x: 0.5,
            y: 0.3,
            em: 42,
            colour: WHITE,
            bold: true,
            plate: { colour: RED, opacity: 1 },
          })
        );
      }
    }
    drawn.set(image, boxes);
    return image as ImageData;
  };
  return {
    loadFrame: (name) => {
      const frame = RAW.frames.find((entry) => entry.name === name);
      return frame
        ? Promise.resolve(drawAt(frame.atMs))
        : Promise.reject(new Error("gone"));
    },
    findText: (image) => {
      calls += 1;
      return Promise.resolve(drawn.get(image) ?? []);
    },
    calls: () => calls,
  };
};

const SHORT: RawReference = { ...RAW, frames: RAW.frames.slice(0, 6) };

describe("measureReference", () => {
  test(
    "measures a whole video",
    async () => {
      const video = fakeVideo();
      const progress: number[] = [];
      const found = await measureReference(RAW, {
        ...video,
        onProgress: (fraction) => progress.push(fraction),
      });

      expect(found.pace?.value.cutsPerMinute).toBe(10.5);
      expect(found.pace?.value.medianShotMs).toBe(SHOT);

      const captions = found.captions?.value;
      expect(captions).toMatchObject({
        position: "bottom",
        reveal: "line",
        wordsPerLine: 3,
        uppercase: true,
        bold: true,
        highlightBox: false,
        strokeColor: null,
        plateColor: null,
        coverage: 1,
      });
      expect(captions?.centerY).toBeCloseTo(0.86, 1);
      expect(Math.abs((captions?.size ?? 0) - 26 / 360)).toBeLessThan(0.01);
      expect(hexDistance(captions?.textColor ?? null, WHITE)).toBeLessThan(25);
      expect(
        hexDistance(captions?.highlightColor ?? null, YELLOW)
      ).toBeLessThan(40);
      expect(found.captions?.confidence).toBeGreaterThan(0.7);

      // The channel name is neither a caption nor a title.
      expect(found.titles).toHaveLength(1);
      const [title] = found.titles;
      expect(title.value).toMatchObject({
        opening: true,
        bold: true,
        uppercase: true,
        durationMs: 3000,
      });
      expect(title.value.y).toBeCloseTo(0.3, 1);
      expect(Math.abs(title.value.size - 42 / 360)).toBeLessThan(0.015);
      expect(hexDistance(title.value.plateColor, RED)).toBeLessThan(25);

      expect(found.layout?.value).toMatchObject({
        aspect: "16:9",
        padding: 0,
        camera: null,
      });
      expect(found.sound?.value.loudness).toBe(-14.2);

      const names = new Set(RAW.frames.map((frame) => frame.name));
      const parts = [
        found.pace,
        found.captions,
        found.layout,
        found.colour,
        found.sound,
        ...found.titles,
      ];
      for (const part of parts) {
        const moments = part?.moments ?? [];
        expect(moments.length).toBeGreaterThanOrEqual(1);
        expect(moments.length).toBeLessThanOrEqual(5);
        expect(moments.every(({ frame }) => frame && names.has(frame))).toBe(
          true
        );
      }

      expect(video.calls()).toBeLessThanOrEqual(90);
      expect(progress.at(-1)).toBe(1);
      expect(progress).toEqual([...progress].sort((a, b) => a - b));
    },
    SLOW
  );

  test(
    "says not found when there are no words and no sound",
    async () => {
      const found = await measureReference(
        { ...SHORT, hasAudio: false, loudness: null },
        fakeVideo({ withText: false })
      );
      expect(found.captions).toBeNull();
      expect(found.titles).toEqual([]);
      expect(found.sound).toBeNull();
      expect(found.pace?.value.silenceShare).toBeNull();
    },
    SLOW
  );

  test(
    "stops when asked",
    async () => {
      const video = fakeVideo();
      const controller = new AbortController();
      const error = await measureReference(SHORT, {
        loadFrame: video.loadFrame,
        findText: (image) => {
          if (video.calls() === 2) {
            controller.abort();
          }
          return video.findText(image);
        },
        signal: controller.signal,
      }).catch((problem: unknown) => problem);
      expect((error as Error).name).toBe("AbortError");
      expect(video.calls()).toBe(3);
    },
    SLOW
  );

  test(
    "passes on that the stills or the text finder don't work",
    async () => {
      const video = fakeVideo();
      const noStills = measureReference(SHORT, {
        ...video,
        loadFrame: () => Promise.reject(new Error("gone")),
      });
      await expect(noStills).rejects.toThrow("could not be read");
      const noFinder = measureReference(SHORT, {
        ...video,
        findText: () => Promise.reject(new Error("No text model.")),
      });
      await expect(noFinder).rejects.toThrow("No text model.");
    },
    SLOW
  );
});
