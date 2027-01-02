// Measures one video from what ffmpeg found (`native-reference.ts`) and its
// stills: pace, layout, colour, captions, titles, zooms and sound. Each part
// says "not found" (null) rather than guess. Everything that decides something
// is in the pure files next to this one; here the stills are loaded, in turns,
// so the window stays quick while a video is read.

import type { FrameSample, RawReference } from "@/studio/lib/native-reference";
import { findBorder } from "@/studio/references/measure/border";
import { findCamera } from "@/studio/references/measure/camera";
import { measureColour } from "@/studio/references/measure/colour";
import { findCuts } from "@/studio/references/measure/cuts";
import {
  type FramePrint,
  printFrame,
} from "@/studio/references/measure/frame-print";
import { measureLayout } from "@/studio/references/measure/layout";
import { momentsAt, momentsOverall } from "@/studio/references/measure/moments";
import { spreadOver } from "@/studio/references/measure/numbers";
import { measurePace } from "@/studio/references/measure/pace";
import { cropGrey, greyCopy } from "@/studio/references/measure/picture-scale";
import { readWords } from "@/studio/references/measure/read-words";
import {
  createStillMap,
  fillStillMap,
  MAP_STILLS,
  type StillMap,
} from "@/studio/references/measure/still-map";
import {
  createStillSource,
  type StillSource,
} from "@/studio/references/measure/still-source";
import { spreadStills } from "@/studio/references/measure/text-plan";
import {
  measureZooms,
  type TimedStill,
} from "@/studio/references/measure/zooms";
import type { findText as FindText } from "@/studio/references/text-finder";
import type {
  Measured,
  ReferenceMeasurement,
  SoundFinding,
} from "@/studio/references/types";

/** Raise when the numbers get better, so older ones are measured again. */
export const MEASURE_VERSION = 2;

export interface MeasureDeps {
  /** The pixels of a still, by its file name. */
  loadFrame: (name: string) => Promise<ImageData>;
  findText: typeof FindText;
  /** 0 to 1, never going back. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Shares of the progress: loading, looking, and then the words. */
const LOADED = 0.2;
const LOOKED = 0.25;
const ROWS_AT_ONCE = 60;

interface Stills {
  prints: Map<string, FramePrint>;
  /** Small grey copies of all of them, for the zooms. */
  greys: TimedStill[];
  /** A few stills over the whole video, for what stays and what moves. */
  kept: ImageData[];
}

const loadStills = async (
  raw: RawReference,
  source: StillSource,
  onProgress: (fraction: number) => void
): Promise<Stills> => {
  const prints = new Map<string, FramePrint>();
  const greys: TimedStill[] = [];
  const kept: ImageData[] = [];
  const keep = new Set(spreadOver(spreadStills(raw.frames), MAP_STILLS));
  const ordered: FrameSample[] = [...raw.frames].sort(
    (a, b) => a.atMs - b.atMs
  );
  for (const [index, frame] of ordered.entries()) {
    const image = await source.load(frame);
    if (image) {
      prints.set(frame.name, printFrame(image));
      greys.push({ atMs: frame.atMs, still: greyCopy(image) });
      if (keep.has(frame)) {
        kept.push(image);
      }
    }
    onProgress((index + 1) / ordered.length);
    await source.breathe();
  }
  return { prints, greys, kept };
};

const mapStills = async (
  images: readonly ImageData[],
  source: StillSource
): Promise<StillMap> => {
  const map = createStillMap(images);
  for (let row = 0; row < map.height; row += ROWS_AT_ONCE) {
    fillStillMap(map, row, row + ROWS_AT_ONCE);
    await source.breathe();
  }
  return map;
};

const measureSound = (raw: RawReference): Measured<SoundFinding> | null =>
  raw.hasAudio && raw.loudness
    ? {
        value: {
          loudness: raw.loudness.integrated,
          loudnessRange: raw.loudness.range,
        },
        confidence: 0.95,
        moments: momentsOverall(raw.frames),
      }
    : null;

/**
 * Throws the signal's reason when stopped, and in plain words when none of
 * the stills can be read.
 */
export const measureReference = async (
  raw: RawReference,
  deps: MeasureDeps
): Promise<ReferenceMeasurement> => {
  const { loadFrame, findText, onProgress, signal } = deps;
  let reached = 0;
  const report = (fraction: number) => {
    if (fraction > reached) {
      reached = Math.min(1, fraction);
      onProgress?.(reached);
    }
  };
  const source = createStillSource(loadFrame, signal);
  const { prints, greys, kept } = await loadStills(raw, source, (part) =>
    report(part * LOADED)
  );
  if (kept.length === 0) {
    throw new Error("The pictures of this video could not be read.");
  }

  const cuts = findCuts(
    raw,
    raw.frames.flatMap(({ atMs, burst, name }) => {
      const print = prints.get(name);
      return print ? [{ atMs, burst, print }] : [];
    })
  );
  const map = await mapStills(kept, source);
  const border = findBorder(map);
  await source.breathe();
  const camera = findCamera(map);
  await source.breathe();
  const layout = measureLayout(raw, border, camera, raw.frames, kept.length);
  const colour = measureColour(kept, raw.frames, border?.rect ?? null);
  const zooms = await measureZooms(
    border
      ? greys.map(({ atMs, still }) => ({
          atMs,
          still: cropGrey(still, border.rect, kept[0].width),
        }))
      : greys,
    cuts.cuts,
    raw.durationMs,
    source.breathe
  );
  report(LOOKED);

  const words = await readWords({
    raw,
    source,
    findText,
    prints,
    onProgress: (part) => report(LOOKED + part * (1 - LOOKED)),
  });
  report(1);
  return {
    measureVersion: MEASURE_VERSION,
    durationMs: raw.durationMs,
    width: raw.width,
    height: raw.height,
    pace: measurePace(raw, cuts),
    captions: words.captions,
    titles: words.titles,
    layout,
    colour,
    sound: measureSound(raw),
    zooms: zooms && {
      ...zooms,
      moments: momentsAt(
        raw.frames,
        zooms.moments.map(({ atMs }) => atMs)
      ),
    },
  };
};
