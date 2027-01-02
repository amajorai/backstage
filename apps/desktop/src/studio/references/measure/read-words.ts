// The text part of the measuring: runs the finder on the chosen stills, tells
// fixed text, captions and titles apart, and looks closely at the letters of
// the captions and the titles.

import type { FrameSample, RawReference } from "@/studio/lib/native-reference";
import {
  type CaptionBand,
  findCaptionBand,
  isInBand,
} from "@/studio/references/measure/caption-band";
import {
  type CaptionRun,
  countSteps,
  findReveal,
} from "@/studio/references/measure/caption-reveal";
import {
  type LineToScan,
  linesToScan,
  measureCaptions,
  type SeenBlock,
} from "@/studio/references/measure/captions";
import {
  findFixedText,
  isFixedLine,
  type TextTrack,
} from "@/studio/references/measure/fixed-text";
import {
  comparePrints,
  type FramePrint,
} from "@/studio/references/measure/frame-print";
import { type LineScan, scanLine } from "@/studio/references/measure/line-scan";
import {
  isStop,
  type StillSource,
} from "@/studio/references/measure/still-source";
import {
  readableLines,
  type TextBlock,
  type TextStill,
  toBlocks,
} from "@/studio/references/measure/text-lines";
import { readLook, type TextLook } from "@/studio/references/measure/text-look";
import {
  BURST_READS,
  planBurstReads,
  planFirstReads,
  STILLS_PER_BURST,
} from "@/studio/references/measure/text-plan";
import {
  markTitle,
  showsMark,
  type TitleMark,
} from "@/studio/references/measure/title-mark";
import {
  biggestLine,
  stayOf,
  type TitleCheck,
  type TitleTrack,
  trackTitles,
} from "@/studio/references/measure/title-track";
import {
  measureTitles,
  type TitleCandidate,
} from "@/studio/references/measure/titles";
import type { findText as FindText } from "@/studio/references/text-finder";
import type { ReferenceMeasurement } from "@/studio/references/types";

export interface WordsJob {
  raw: RawReference;
  source: StillSource;
  findText: typeof FindText;
  /** Of every still that could be read, by its name. */
  prints: ReadonlyMap<string, FramePrint>;
  /** 0 to 1 over this part. */
  onProgress: (fraction: number) => void;
}

type Words = Pick<ReferenceMeasurement, "captions" | "titles">;

const SPREAD_SCANS = 12;
const BURST_SCANS = 8;
/** Enough changes of the words to know how they come in. */
const ENOUGH_CHANGES = 6;
const MOST_TRACKS = 30;
const TITLE_SCANS = 3;
/** Text has the longest part of the progress; what follows is quick. */
const READING_PART = 0.85;
/** From this share of unchanged picture on, nothing moves. */
const UNMOVED = 0.85;

interface Reader {
  read: (frame: FrameSample) => Promise<TextStill | null>;
  /** The finder's own problem, when it never worked. */
  problem: () => Error | null;
}

const createReader = (job: WordsJob, planned: number): Reader => {
  const { source, findText, onProgress } = job;
  let asked = 0;
  let worked = 0;
  let failure: Error | null = null;
  return {
    problem: () => (worked === 0 ? failure : null),
    read: async (frame) => {
      const image = await source.load(frame);
      asked += 1;
      if (!image) {
        return null;
      }
      try {
        const boxes = await findText(image, { signal: source.signal });
        worked += 1;
        return { frame, lines: readableLines(boxes) };
      } catch (error) {
        if (isStop(error, source.signal)) {
          throw error;
        }
        failure ??=
          error instanceof Error
            ? error
            : new Error("The words in this video could not be read.");
        return null;
      } finally {
        onProgress((Math.min(asked, planned) / planned) * READING_PART);
      }
    },
  };
};

const readAll = async (
  reader: Reader,
  source: StillSource,
  frames: readonly FrameSample[]
): Promise<TextStill[]> => {
  const stills: TextStill[] = [];
  for (const frame of frames) {
    const still = await reader.read(frame);
    if (still) {
      stills.push(still);
    }
    await source.breathe();
  }
  return stills;
};

const scanLines = async (
  source: StillSource,
  lines: readonly LineToScan[]
): Promise<LineScan[]> => {
  const scans: LineScan[] = [];
  for (const { frame, line, free } of lines) {
    const image = await source.load(frame);
    if (image) {
      scans.push(scanLine(image, line, free));
    }
  }
  return scans;
};

/** The caption of one still, or null. */
const captionIn = (
  band: CaptionBand,
  fixed: readonly TextTrack[],
  still: TextStill
): TextBlock | null => {
  const free = still.lines.filter((line) => !isFixedLine(fixed, line));
  const distance = (block: TextBlock) => Math.abs(block.centerY - band.centerY);
  const [closest] = toBlocks(free)
    .filter((block) => isInBand(band, block))
    .sort((a, b) => distance(a) - distance(b));
  return closest ?? null;
};

const seenIn = (stills: readonly TextStill[], run: CaptionRun): SeenBlock[] =>
  run.flatMap((block, index) =>
    block ? [{ frame: stills[index].frame, block }] : []
  );

const readCaptions = async (
  job: WordsJob,
  reader: Reader,
  band: CaptionBand,
  stills: readonly TextStill[],
  fixed: readonly TextTrack[]
): Promise<Words["captions"]> => {
  const { raw, source } = job;
  const spread: SeenBlock[] = band.sightings.map(({ still, block }) => ({
    frame: stills[still].frame,
    block,
  }));
  const times = spread.map((seen) => seen.frame.atMs);
  const runs: CaptionRun[] = [];
  const inRuns: SeenBlock[] = [];
  for (const frames of planBurstReads(raw.frames, times)) {
    const { grown, replaced } = countSteps(runs);
    if (runs.length >= 2 && grown + replaced >= ENOUGH_CHANGES) {
      break;
    }
    const read = await readAll(reader, source, frames);
    const run = read.map((still) => captionIn(band, fixed, still));
    runs.push(run);
    inRuns.push(...seenIn(read, run));
  }
  const scans = await scanLines(source, [
    ...linesToScan(spread, SPREAD_SCANS),
    ...linesToScan(inRuns, BURST_SCANS),
  ]);
  await source.breathe();
  const look = readLook(
    scans,
    spread.flatMap(({ block }) => block.lines.map((line) => line.text))
  );
  return look
    ? measureCaptions({
        band,
        reveal: findReveal(
          spread.map((seen) => seen.block),
          runs
        ),
        look,
        times,
        frames: raw.frames,
        hasAudio: raw.hasAudio,
      })
    : null;
};

interface FollowedTitle {
  track: TitleTrack;
  mark: TitleMark | null;
  /** The stills that show it for certain. */
  firstMs: number;
  lastMs: number;
  /** Its place in time is between these, which don't show it. */
  fromMs: number;
  toMs: number;
  checks: TitleCheck[];
}

const startFollowing = async (
  source: StillSource,
  track: TitleTrack,
  stills: readonly TextStill[]
): Promise<FollowedTitle> => {
  const { block, first, last } = track;
  const biggest = biggestLine(block);
  const at = block.lines.findIndex((entry) => entry.height === biggest);
  const shown =
    stills
      .slice(first, last + 1)
      .find((still) => still.lines.includes(block.lines[0]))?.frame ??
    stills[first].frame;
  const image = await source.load(shown);
  return {
    track,
    mark: image
      ? markTitle(image, block.lines[at], {
          above: at === 0,
          below: at === block.lines.length - 1,
        })
      : null,
    firstMs: stills[first].frame.atMs,
    lastMs: stills[last].frame.atMs,
    fromMs: stills[first - 1]?.frame.atMs ?? Number.NEGATIVE_INFINITY,
    toMs: stills[last + 1]?.frame.atMs ?? Number.POSITIVE_INFINITY,
    checks: [],
  };
};

/** Looks at every still in which one of the titles could still be there. */
const followTitles = async (
  source: StillSource,
  titles: readonly FollowedTitle[],
  frames: readonly FrameSample[]
): Promise<void> => {
  for (const frame of frames) {
    const { atMs } = frame;
    const possible = titles.filter(
      (title) => atMs >= title.fromMs && atMs <= title.toMs
    );
    for (const title of possible) {
      const isKnown = atMs >= title.firstMs && atMs <= title.lastMs;
      if (isKnown) {
        title.checks.push({ atMs, present: true });
      } else if (title.mark) {
        const image = await source.load(frame);
        if (image) {
          title.checks.push({ atMs, present: showsMark(image, title.mark) });
        }
      } else if (atMs === title.fromMs || atMs === title.toMs) {
        title.checks.push({ atMs, present: false });
      }
    }
    if (possible.length > 0) {
      await source.breathe();
    }
  }
};

/** Whether the picture changes while the words stay. */
const movesAround = (
  times: readonly number[],
  frames: readonly FrameSample[],
  prints: WordsJob["prints"]
): boolean => {
  const shown = times.flatMap((atMs) => {
    const frame = frames.find((entry) => entry.atMs === atMs);
    const print = frame ? prints.get(frame.name) : undefined;
    return print ? [print] : [];
  });
  return shown.slice(1).some((print, index) => {
    const { sameShare, difference } = comparePrints(shown[index], print);
    return sameShare <= UNMOVED && difference > 1;
  });
};

const lookOf = async (
  source: StillSource,
  { track }: FollowedTitle,
  times: readonly number[],
  frames: readonly FrameSample[]
): Promise<TextLook | null> => {
  const { lines } = track.block;
  const biggest = biggestLine(track.block);
  const shown = frames.filter((frame) => times.includes(frame.atMs));
  const scans = await scanLines(
    source,
    linesToScan(
      shown.map((frame) => ({ frame, block: track.block })),
      TITLE_SCANS
    ).filter(({ line }) => line.height >= biggest * 0.8)
  );
  return readLook(
    scans,
    lines.map((line) => line.text)
  );
};

const readTitles = async (
  job: WordsJob,
  stills: readonly TextStill[]
): Promise<Words["titles"]> => {
  const { raw, source } = job;
  const scale = raw.height / Math.max(1, Math.min(raw.width, raw.height));
  // A page that scrolls gives hundreds; the biggest words are the likely ones.
  const tracks = trackTitles(stills, scale)
    .sort((a, b) => biggestLine(b.block) - biggestLine(a.block))
    .slice(0, MOST_TRACKS);
  const followed: FollowedTitle[] = [];
  for (const track of tracks) {
    followed.push(await startFollowing(source, track, stills));
  }
  const frames = [...raw.frames].sort((a, b) => a.atMs - b.atMs);
  await followTitles(source, followed, frames);
  const candidates: TitleCandidate[] = [];
  for (const title of followed) {
    const stay = stayOf(title.checks, title.firstMs, raw.durationMs);
    if (stay.times.length >= 2) {
      candidates.push({
        track: title.track,
        stay,
        look: await lookOf(source, title, stay.times, frames),
        moves: movesAround(stay.times, frames, job.prints),
      });
      await source.breathe();
    }
  }
  return measureTitles(candidates, raw.frames);
};

/** Captions and titles. Throws the finder's problem when it never worked. */
export const readWords = async (job: WordsJob): Promise<Words> => {
  const { raw, source } = job;
  const first = planFirstReads(raw.frames);
  const planned = first.length + BURST_READS * STILLS_PER_BURST;
  const reader = createReader(job, planned);
  const stills = await readAll(reader, source, first);
  const problem = reader.problem();
  if (problem) {
    throw problem;
  }
  const fixed = findFixedText(stills, raw.durationMs);
  const changing = stills.map(({ frame, lines }) => ({
    frame,
    lines: lines.filter((line) => !isFixedLine(fixed, line)),
  }));
  const band = findCaptionBand(changing, stills);
  const captions = band
    ? await readCaptions(job, reader, band, stills, fixed)
    : null;
  job.onProgress(READING_PART);
  const inCaptions = new Set(
    band?.sightings.flatMap(({ block }) => block.lines)
  );
  const titles = await readTitles(
    job,
    changing.map(({ frame, lines }) => ({
      frame,
      lines: lines.filter((line) => !inCaptions.has(line)),
    }))
  );
  job.onProgress(1);
  return { captions, titles };
};
