// Zoom: automatic zoom segments from clicks, and the view (scale + centre) at
// any source time. Pure functions of time, like the cursor sampler.

import type { CursorSampler } from "@/studio/lib/cursor";
import { clamp, easeInOutCubic, lerp } from "@/studio/lib/math";
import {
  type CursorClick,
  DEFAULT_ZOOM_EASE_MS,
  DEFAULT_ZOOM_SCALE,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  type ZoomSegment,
  type ZoomSettings,
} from "@/studio/types";

/** What part of the screen recording is visible. */
export interface ViewState {
  /** 1 shows the whole recording; 2 shows half its width and height. */
  scale: number;
  /** Centre of the visible part, normalized to the recording (0 to 1). */
  cx: number;
  cy: number;
  /** Zoom progress, 0 (not zoomed) to 1 (fully zoomed in). */
  amount: number;
}

export const IDENTITY_VIEW: ViewState = {
  scale: 1,
  cx: 0.5,
  cy: 0.5,
  amount: 0,
};

/** Shortest zoom segment the editor keeps. */
export const MIN_ZOOM_SEGMENT_MS = 300;

export interface AutoZoomOptions {
  scale: number;
  /** Start easing in this long before the first click of a group. */
  leadMs: number;
  /** Stay zoomed this long after the last click of a group. */
  holdMs: number;
  /** Clicks closer together than this belong to one zoom. */
  groupGapMs: number;
  /** Two zooms closer than this are joined instead of zooming out and back in. */
  mergeGapMs: number;
}

export const DEFAULT_AUTO_ZOOM_OPTIONS: AutoZoomOptions = {
  scale: DEFAULT_ZOOM_SCALE,
  leadMs: 500,
  holdMs: 1800,
  groupGapMs: 3000,
  mergeGapMs: 1200,
};

const isInsideCapture = (click: CursorClick): boolean =>
  click.x >= 0 && click.x <= 1 && click.y >= 0 && click.y <= 1;

/**
 * Turns left clicks into zoom segments that follow the cursor: one zoom per
 * group of clicks, starting shortly before the first click and held for a
 * moment after the last. Clicks outside the captured area are ignored.
 */
export const generateAutoZooms = (
  presses: readonly CursorClick[],
  durationMs: number,
  options: Partial<AutoZoomOptions> = {},
  createId: () => string = () => crypto.randomUUID()
): ZoomSegment[] => {
  const settings = { ...DEFAULT_AUTO_ZOOM_OPTIONS, ...options };
  const clicks = presses
    .filter((click) => click.button === "left" && isInsideCapture(click))
    .sort((a, b) => a.t - b.t);

  const spans: { start: number; end: number }[] = [];
  let groupStart: number | null = null;
  let groupEnd = 0;
  const closeGroup = (): void => {
    if (groupStart === null) {
      return;
    }
    const start = clamp(groupStart - settings.leadMs, 0, durationMs);
    const end = clamp(groupEnd + settings.holdMs, 0, durationMs);
    const previous = spans.at(-1);
    if (previous && start - previous.end < settings.mergeGapMs) {
      previous.end = Math.max(previous.end, end);
    } else {
      spans.push({ start, end });
    }
    groupStart = null;
  };

  for (const click of clicks) {
    if (groupStart !== null && click.t - groupEnd > settings.groupGapMs) {
      closeGroup();
    }
    if (groupStart === null) {
      groupStart = click.t;
    }
    groupEnd = click.t;
  }
  closeGroup();

  return spans
    .filter((span) => span.end - span.start >= MIN_ZOOM_SEGMENT_MS)
    .map((span) => ({
      id: createId(),
      start: span.start,
      end: span.end,
      scale: clamp(settings.scale, MIN_ZOOM_SCALE, MAX_ZOOM_SCALE),
      focus: { mode: "cursor" as const },
      origin: "auto" as const,
    }));
};

/**
 * Sorts segments, clamps them to the recording and removes overlaps: an
 * earlier segment wins and a later one starts where it ends. Segments shorter
 * than `MIN_ZOOM_SEGMENT_MS` are dropped.
 */
export const normalizeZooms = (
  zooms: readonly ZoomSegment[],
  durationMs: number
): ZoomSegment[] => {
  const sorted = [...zooms].sort((a, b) => a.start - b.start);
  const result: ZoomSegment[] = [];
  let cursor = 0;
  for (const zoom of sorted) {
    const start = clamp(zoom.start, cursor, durationMs);
    const end = clamp(zoom.end, start, durationMs);
    if (end - start < MIN_ZOOM_SEGMENT_MS) {
      continue;
    }
    result.push({
      ...zoom,
      start,
      end,
      scale: clamp(zoom.scale, MIN_ZOOM_SCALE, MAX_ZOOM_SCALE),
    });
    cursor = end;
  }
  return result;
};

/**
 * Replaces the automatic segments with freshly generated ones and keeps every
 * manual segment. A generated segment that overlaps a manual one is dropped,
 * so regenerating never changes a zoom the user placed by hand.
 */
export const replaceAutoZooms = (
  existing: readonly ZoomSegment[],
  generated: readonly ZoomSegment[],
  durationMs: number
): ZoomSegment[] => {
  const manual = existing.filter((zoom) => zoom.origin === "manual");
  const fresh = generated.filter(
    (zoom) =>
      !manual.some((kept) => zoom.start < kept.end && zoom.end > kept.start)
  );
  return normalizeZooms([...manual, ...fresh], durationMs);
};

const findSegment = (
  zooms: readonly ZoomSegment[],
  sourceMs: number
): ZoomSegment | null => {
  for (const zoom of zooms) {
    if (sourceMs >= zoom.start && sourceMs <= zoom.end) {
      return zoom;
    }
  }
  return null;
};

/** 0 to 1: how far the segment has eased in (or not yet eased out) at a time. */
const segmentAmount = (zoom: ZoomSegment, sourceMs: number): number => {
  const half = (zoom.end - zoom.start) / 2;
  const easeIn = Math.min(zoom.easeInMs ?? DEFAULT_ZOOM_EASE_MS, half);
  const easeOut = Math.min(zoom.easeOutMs ?? DEFAULT_ZOOM_EASE_MS, half);
  if (easeIn > 0 && sourceMs < zoom.start + easeIn) {
    return easeInOutCubic((sourceMs - zoom.start) / easeIn);
  }
  if (easeOut > 0 && sourceMs > zoom.end - easeOut) {
    return easeInOutCubic((zoom.end - sourceMs) / easeOut);
  }
  return 1;
};

/** Longest and shortest averaging window for a view that follows the cursor. */
const FOLLOW_WINDOW_LOOSE_MS = 2600;
const FOLLOW_WINDOW_TIGHT_MS = 500;

const focusPoint = (
  zoom: ZoomSegment,
  settings: ZoomSettings,
  sampler: CursorSampler | null,
  sourceMs: number
): { x: number; y: number } => {
  if (zoom.focus.mode === "fixed") {
    return { x: zoom.focus.x, y: zoom.focus.y };
  }
  if (!sampler?.hasData) {
    return { x: 0.5, y: 0.5 };
  }
  const follow = clamp(settings.followCursor, 0, 1);
  if (follow === 0) {
    // Locked: stay where the cursor was when the zoom finished easing in.
    const easeIn = Math.min(
      zoom.easeInMs ?? DEFAULT_ZOOM_EASE_MS,
      (zoom.end - zoom.start) / 2
    );
    return sampler.smooth(zoom.start + easeIn, FOLLOW_WINDOW_TIGHT_MS);
  }
  return sampler.smooth(
    sourceMs,
    lerp(FOLLOW_WINDOW_LOOSE_MS, FOLLOW_WINDOW_TIGHT_MS, follow)
  );
};

/**
 * The view at a source time. The visible part never leaves the recording: the
 * centre is clamped so that a zoom next to an edge stops at the edge.
 */
export const viewAt = (
  zooms: readonly ZoomSegment[],
  settings: ZoomSettings,
  sampler: CursorSampler | null,
  sourceMs: number
): ViewState => {
  if (!settings.enabled) {
    return IDENTITY_VIEW;
  }
  const zoom = findSegment(zooms, sourceMs);
  if (!zoom) {
    return IDENTITY_VIEW;
  }
  const amount = segmentAmount(zoom, sourceMs);
  if (amount <= 0) {
    return IDENTITY_VIEW;
  }
  const targetScale = clamp(zoom.scale, MIN_ZOOM_SCALE, MAX_ZOOM_SCALE);
  const scale = lerp(1, targetScale, amount);
  const focus = focusPoint(zoom, settings, sampler, sourceMs);

  // Where the centre ends up at full zoom, then travel there from the middle
  // of the frame as the zoom eases in. This path keeps the visible part inside
  // the recording at every step (see the proof in the tests).
  const targetHalf = 0.5 / targetScale;
  const targetX = clamp(focus.x, targetHalf, 1 - targetHalf);
  const targetY = clamp(focus.y, targetHalf, 1 - targetHalf);
  const half = 0.5 / scale;
  return {
    scale,
    cx: clamp(lerp(0.5, targetX, amount), half, 1 - half),
    cy: clamp(lerp(0.5, targetY, amount), half, 1 - half),
    // A closer shot is a cut, not a zoom: the camera bubble does not shrink.
    amount: zoom.fromStyle ? 0 : amount,
  };
};
