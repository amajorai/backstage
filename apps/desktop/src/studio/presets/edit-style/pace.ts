// The pace of an edit: shortens long pauses, then cuts between a wide and a
// closer shot of the recording until the video has as many cuts as the style
// asks for. Pure.
//
// A closer shot is a zoom without easing (`ZoomSegment.fromStyle`), which the
// preview and the export draw as a hard cut. The sound runs on under it, so
// no word is ever cut, and applying another style only swaps these zooms.

import { mergeRanges, planCuts } from "@/studio/ai/cut-plan";
import { followClips } from "@/studio/lib/editing/follow-clips";
import {
  fitTransitions,
  mainClipStarts,
  mainTrackDuration,
} from "@/studio/lib/editing/main-track";
import { isRecordingFootage, segmentMediaId } from "@/studio/lib/editing/media";
import { segmentDuration } from "@/studio/lib/editing/segments";
import {
  sourceRangeToOutputRanges,
  type TimeRange,
} from "@/studio/lib/timeline";
import { MIN_ZOOM_SEGMENT_MS, normalizeZooms } from "@/studio/lib/zoom";
import {
  type CutPlace,
  placeCuts,
  type Stretch,
  shareCuts,
} from "@/studio/presets/edit-style/cut-places";
import type { PaceRule } from "@/studio/presets/edit-style/types";
import { HOOK_MS } from "@/studio/references/types";
import type {
  Clip,
  TranscriptWord,
  VideoEdit,
  ZoomSegment,
} from "@/studio/types";

/**
 * Two pieces of the recording in a row look like one shot when less than
 * this was taken out between them (a pause in front of the same camera).
 */
const SAME_SHOT_GAP_MS = 2000;
/** Two cuts closer than this are seen as one. */
const SAME_CUT_MS = 120;
/** Kept around a word when a pause next to it is shortened. */
const WORD_MARGIN_MS = 60;
/** Smaller differences of a pause are not worth a cut. */
const MIN_PAUSE_CUT_MS = 80;
const SENTENCE_END = /[.!?…。！？]["'”’)]*$/u;
const CLAUSE_END = /[,;:，、；：]$/u;

export interface PaceContext {
  /** Quiet parts of the recording, source time. */
  silences: readonly TimeRange[];
  /** Words of the transcript, source time. */
  words: readonly TranscriptWord[];
  /** Length of the recording. */
  sourceDurationMs: number;
  createId: () => string;
}

export interface PaceOfEdit {
  durationMs: number;
  /** Output times at which the picture jumps. */
  cuts: number[];
  hookCuts: number;
  /** Longest pause left in, output time; 0 when there is none. */
  longestSilenceMs: number;
}

/** True when the picture jumps between two clips that play in a row. */
const isPictureCut = (before: Clip, after: Clip): boolean => {
  if (after.transitionIn) {
    return true;
  }
  if (!(isRecordingFootage(before) && isRecordingFootage(after))) {
    return (
      segmentMediaId(before) !== segmentMediaId(after) ||
      before.sourceEnd !== after.sourceStart
    );
  }
  const gap = after.sourceStart - before.sourceEnd;
  return gap < -1 || gap >= SAME_SHOT_GAP_MS;
};

const clipCuts = (clips: readonly Clip[]): number[] => {
  const starts = mainClipStarts(clips);
  return starts.filter(
    (_start, index) => index > 0 && isPictureCut(clips[index - 1], clips[index])
  );
};

/** Output times at which a zoom changes the picture at once. */
const zoomCuts = (edit: VideoEdit): number[] => {
  if (!edit.zoom.enabled) {
    return [];
  }
  const cuts: number[] = [];
  for (const zoom of edit.zooms) {
    const shown = sourceRangeToOutputRanges(edit.clips, zoom.start, zoom.end);
    const first = shown.at(0);
    const last = shown.at(-1);
    if (first && zoom.easeInMs === 0) {
      cuts.push(first.start);
    }
    if (last && zoom.easeOutMs === 0) {
      cuts.push(last.end);
    }
  }
  return cuts;
};

/** Sorted, without the ends of the video and without doubles. */
const tidyCuts = (cuts: readonly number[], durationMs: number): number[] => {
  const result: number[] = [];
  for (const cut of [...cuts].sort((a, b) => a - b)) {
    const previous = result.at(-1);
    if (
      cut > SAME_CUT_MS &&
      cut < durationMs - SAME_CUT_MS &&
      (previous === undefined || cut - previous > SAME_CUT_MS)
    ) {
      result.push(cut);
    }
  }
  return result;
};

/** How long each pause still is in the edited video. */
const pausesLeft = (
  clips: readonly Clip[],
  silences: readonly TimeRange[]
): number[] =>
  mergeRanges(
    silences
      .flatMap(({ start, end }) => sourceRangeToOutputRanges(clips, start, end))
      // Pieces of one pause on both sides of a cut play as one pause.
      .map(({ start, end }) => ({
        start: Math.round(start),
        end: Math.round(end),
      }))
  ).map(({ start, end }) => end - start);

export const paceOf = (
  edit: VideoEdit,
  context: Pick<PaceContext, "silences">
): PaceOfEdit => {
  const durationMs = mainTrackDuration(edit.clips);
  const cuts = tidyCuts(
    [...clipCuts(edit.clips), ...zoomCuts(edit)],
    durationMs
  );
  return {
    durationMs,
    cuts,
    hookCuts: cuts.filter((cut) => cut < HOOK_MS).length,
    longestSilenceMs: Math.max(0, ...pausesLeft(edit.clips, context.silences)),
  };
};

/** How many cuts a video of this length has in the style. */
export const cutTarget = (
  rule: PaceRule,
  durationMs: number
): { total: number; hook: number } => {
  const total = Math.round((rule.cutsPerMinute * durationMs) / 60_000);
  return {
    total,
    hook: durationMs > HOOK_MS ? Math.min(rule.hookCuts, total) : total,
  };
};

// ---------------------------------------------------------------------------
// Pauses
// ---------------------------------------------------------------------------

/** The parts of a pause that no word reaches into. */
const withoutWords = (
  pause: TimeRange,
  words: readonly TranscriptWord[]
): TimeRange[] => {
  let parts: TimeRange[] = [pause];
  for (const word of words) {
    const start = word.start - WORD_MARGIN_MS;
    const end = word.end + WORD_MARGIN_MS;
    if (end <= pause.start || start >= pause.end) {
      continue;
    }
    parts = parts.flatMap((part) =>
      end <= part.start || start >= part.end
        ? [part]
        : [
            { start: part.start, end: start },
            { start: end, end: part.end },
          ].filter((rest) => rest.end > rest.start)
    );
  }
  return parts;
};

/** What to take out so that no pause is longer than `maxSilenceMs`. */
export const pauseCuts = (
  context: Pick<PaceContext, "silences" | "words">,
  maxSilenceMs: number
): TimeRange[] =>
  mergeRanges(context.silences)
    .flatMap((pause) => withoutWords(pause, context.words))
    .filter(
      (pause) => pause.end - pause.start >= maxSilenceMs + MIN_PAUSE_CUT_MS
    )
    .map((pause) => ({
      start: pause.start + maxSilenceMs / 2,
      end: pause.end - maxSilenceMs / 2,
    }));

// ---------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------

/** Output places between words, best after a sentence; else inside pauses. */
const cutPlaces = (
  clips: readonly Clip[],
  { silences, words }: Pick<PaceContext, "silences" | "words">
): CutPlace[] => {
  const places: { range: TimeRange; weight: number }[] = [];
  for (let index = 1; index < words.length; index++) {
    const before = words[index - 1];
    const after = words[index];
    let weight = 0;
    if (SENTENCE_END.test(before.text)) {
      weight = 1;
    } else if (CLAUSE_END.test(before.text)) {
      weight = 0.5;
    }
    places.push({
      range: {
        start: before.end,
        end: Math.max(before.end + 1, after.start),
      },
      weight,
    });
  }
  for (const range of silences) {
    places.push({ range, weight: 0.6 });
  }
  return places
    .flatMap(({ range, weight }) => {
      const shown = sourceRangeToOutputRanges(clips, range.start, range.end);
      return shown.map(({ start, end }) => ({
        atMs: (start + end) / 2,
        weight,
      }));
    })
    .sort((a, b) => a.atMs - b.atMs);
};

/** Output ranges where a closer shot cannot go, merged. */
const takenRanges = (edit: VideoEdit): TimeRange[] => {
  const taken = edit.zooms.flatMap((zoom) =>
    sourceRangeToOutputRanges(edit.clips, zoom.start, zoom.end)
  );
  const starts = mainClipStarts(edit.clips);
  for (const [index, clip] of edit.clips.entries()) {
    if (!isRecordingFootage(clip)) {
      const start = starts[index];
      taken.push({ start, end: start + segmentDuration(clip) });
    }
  }
  return mergeRanges(taken);
};

/** One shot, or the free part of one beside a zoom: the wide view throughout. */
const freeRuns = (
  durationMs: number,
  cuts: readonly number[],
  taken: readonly TimeRange[]
): Stretch[] => {
  const runs: Stretch[] = [];
  const edges = [0, ...cuts, durationMs];
  for (let index = 1; index < edges.length; index++) {
    const end = edges[index];
    let cursor = edges[index - 1];
    for (const range of taken) {
      if (range.end <= cursor || range.start >= end) {
        continue;
      }
      if (range.start > cursor) {
        runs.push({ start: cursor, end: range.start, pairs: true });
      }
      cursor = Math.max(cursor, range.end);
    }
    if (cursor < end) {
      runs.push({ start: cursor, end, pairs: false });
    }
  }
  return runs;
};

/** The runs inside `from..to`. A run that goes on after `to` ends freely. */
const runsWithin = (
  runs: readonly Stretch[],
  from: number,
  to: number
): { run: number; stretch: Stretch }[] =>
  runs.flatMap((run, index) => {
    const start = Math.max(run.start, from);
    const end = Math.min(run.end, to);
    return end > start
      ? [
          {
            run: index,
            stretch: { start, end, pairs: run.pairs && run.end <= to },
          },
        ]
      : [];
  });

/** New cut times per run: first the opening seconds, then the rest. */
const planNewCuts = (
  runs: readonly Stretch[],
  cuts: readonly number[],
  target: { total: number; hook: number },
  durationMs: number,
  places: readonly CutPlace[]
): number[][] => {
  const perRun: number[][] = runs.map(() => []);
  const fill = (from: number, to: number, count: number): number => {
    const parts = runsWithin(runs, from, to);
    const shares = shareCuts(
      parts.map(({ stretch }) => stretch),
      count
    );
    let placed = 0;
    for (const [index, { run, stretch }] of parts.entries()) {
      if (shares[index] > 0) {
        const added = placeCuts(stretch, shares[index], places);
        perRun[run].push(...added);
        placed += added.length;
      }
    }
    return placed;
  };
  const inHook = cuts.filter((cut) => cut < HOOK_MS).length;
  const hookEnd = Math.min(HOOK_MS, durationMs);
  const hookNow = inHook + fill(0, hookEnd, target.hook - inHook);
  fill(hookEnd, durationMs, target.total - hookNow - (cuts.length - inHook));
  for (const [index, run] of runs.entries()) {
    // The zoom after this run starts from the wide shot.
    if (run.pairs && perRun[index].length % 2 === 1) {
      perRun[index].pop();
    }
  }
  return perRun;
};

/** The output range as zooms in source time, one per piece of recording. */
const closerShot = (
  clips: readonly Clip[],
  range: TimeRange,
  scale: number,
  createId: () => string
): ZoomSegment[] => {
  const starts = mainClipStarts(clips);
  const pieces: TimeRange[] = [];
  for (const [index, clip] of clips.entries()) {
    const from = Math.max(range.start, starts[index]);
    const to = Math.min(range.end, starts[index] + segmentDuration(clip));
    if (to <= from || !isRecordingFootage(clip)) {
      continue;
    }
    const start = clip.sourceStart + (from - starts[index]) * clip.speed;
    const end = clip.sourceStart + (to - starts[index]) * clip.speed;
    const last = pieces.at(-1);
    // Over a pause that was taken out the shot is one zoom.
    if (last && start >= last.end && start - last.end < SAME_SHOT_GAP_MS) {
      last.end = end;
    } else {
      pieces.push({ start, end });
    }
  }
  return pieces
    .filter(({ start, end }) => end - start >= MIN_ZOOM_SEGMENT_MS)
    .map(({ start, end }) => ({
      id: createId(),
      start: Math.round(start),
      end: Math.round(end),
      scale,
      focus: { mode: "fixed", x: 0.5, y: 0.5 },
      origin: "manual",
      easeInMs: 0,
      easeOutMs: 0,
      fromStyle: true,
    }));
};

/** The edit without the closer shots an earlier style put in. */
export const withoutStyleShots = (edit: VideoEdit): VideoEdit =>
  edit.zooms.some((zoom) => zoom.fromStyle)
    ? { ...edit, zooms: edit.zooms.filter((zoom) => !zoom.fromStyle) }
    : edit;

const addShots = (
  edit: VideoEdit,
  rule: PaceRule,
  context: PaceContext
): VideoEdit => {
  // Zooms switched off by the user stay off: theirs would come back too.
  const zoomsUsable = edit.zoom.enabled || edit.zooms.length === 0;
  if (rule.punchIn <= 1 || !zoomsUsable) {
    return edit;
  }
  const { cuts, durationMs } = paceOf(edit, context);
  const target = cutTarget(rule, durationMs);
  const runs = freeRuns(durationMs, cuts, takenRanges(edit));
  const perRun = planNewCuts(
    runs,
    cuts,
    target,
    durationMs,
    cutPlaces(edit.clips, context)
  );
  const shots: ZoomSegment[] = [];
  for (const [index, run] of runs.entries()) {
    const edges = [...perRun[index], run.end];
    // Wide, close, wide, close: every second shot after the first new cut.
    for (let at = 0; at + 1 < edges.length; at += 2) {
      shots.push(
        ...closerShot(
          edit.clips,
          { start: edges[at], end: edges[at + 1] },
          rule.punchIn,
          context.createId
        )
      );
    }
  }
  if (shots.length === 0) {
    return edit;
  }
  return {
    ...edit,
    zoom: { ...edit.zoom, enabled: true },
    zooms: normalizeZooms([...edit.zooms, ...shots], context.sourceDurationMs),
  };
};

/** The edit at the style's pace. Applying it twice gives the same edit. */
export const applyPace = (
  edit: VideoEdit,
  rule: PaceRule,
  context: PaceContext
): VideoEdit => {
  let next = withoutStyleShots(edit);
  if (rule.maxSilenceMs !== null) {
    const plan = planCuts(
      next.clips,
      pauseCuts(context, rule.maxSilenceMs),
      context.createId
    );
    if (plan.count > 0) {
      next = followClips(next, fitTransitions(plan.clips));
    }
  }
  return addShots(next, rule, context);
};
