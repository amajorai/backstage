// Math of one media segment (a main-track clip or a media item): its length
// on the timeline, the source frame at a moment of it, splitting, trimming,
// speed and property changes. Pure; every function returns a new object.
//
// A still (image or freeze frame) keeps `sourceStart` at 0 and `sourceEnd`
// at its length; a reversed segment plays `sourceEnd` down to `sourceStart`.

import { clamp } from "@/studio/lib/math";
import {
  type ClipTransform,
  type ColorAdjust,
  type FilterSetting,
  MAX_CLIP_SPEED,
  MAX_TRANSFORM_SCALE,
  MAX_VOLUME,
  type MediaSegment,
  MIN_CLIP_SPEED,
  MIN_ITEM_MS,
  MIN_TRANSFORM_SCALE,
} from "@/studio/types";

/** Output length of a segment. */
export const segmentDuration = (segment: MediaSegment): number =>
  (segment.sourceEnd - segment.sourceStart) / segment.speed;

/**
 * Source time shown `localMs` after the segment starts. Before 0 and past
 * the end it keeps counting (transitions show frames past a cut); the
 * caller clamps to the media.
 */
export const segmentSourceAt = (
  segment: MediaSegment,
  localMs: number,
  still: boolean
): number => {
  if (still) {
    return segment.freezeAtMs ?? 0;
  }
  if (segment.reversed) {
    return segment.sourceEnd - localMs * segment.speed;
  }
  return segment.sourceStart + localMs * segment.speed;
};

/** Fades shortened so they fit the segment's length together. */
const fitFades = <T extends MediaSegment>(segment: T): T => {
  const duration = Math.max(0, segmentDuration(segment));
  const fadeIn = segment.fadeInMs;
  const fadeOut = segment.fadeOutMs;
  if (fadeIn === undefined && fadeOut === undefined) {
    return segment;
  }
  const next = { ...segment };
  if (fadeIn !== undefined) {
    next.fadeInMs = clamp(fadeIn, 0, duration);
  }
  if (fadeOut !== undefined) {
    next.fadeOutMs = clamp(fadeOut, 0, duration - (next.fadeInMs ?? 0));
  }
  return next;
};

/**
 * Splits a segment `localMs` after its start into the part that plays first
 * and the part that plays second. Null when either part would be shorter
 * than `MIN_ITEM_MS`. The first part keeps the fade in, the second the fade
 * out; the caller gives the second part its own id.
 */
export const splitSegment = <T extends MediaSegment>(
  segment: T,
  localMs: number,
  still: boolean
): [T, T] | null => {
  const duration = segmentDuration(segment);
  if (localMs < MIN_ITEM_MS || duration - localMs < MIN_ITEM_MS) {
    return null;
  }
  const { fadeInMs, fadeOutMs, ...rest } = segment;
  const first = { ...rest, ...(fadeInMs === undefined ? {} : { fadeInMs }) };
  const second = {
    ...rest,
    ...(fadeOutMs === undefined ? {} : { fadeOutMs }),
  };
  if (still) {
    return [
      fitFades({ ...first, sourceStart: 0, sourceEnd: localMs } as T),
      fitFades({
        ...second,
        sourceStart: 0,
        sourceEnd: duration - localMs,
      } as T),
    ];
  }
  const cut = segmentSourceAt(segment, localMs, false);
  if (segment.reversed) {
    return [
      fitFades({ ...first, sourceStart: cut } as T),
      fitFades({ ...second, sourceEnd: cut } as T),
    ];
  }
  return [
    fitFades({ ...first, sourceEnd: cut } as T),
    fitFades({ ...second, sourceStart: cut } as T),
  ];
};

export type SegmentEdge = "start" | "end";

/**
 * Moves one edge of a segment by `deltaMs` of output time (positive is to
 * the right: the start edge shortens, the end edge lengthens). The source
 * range stays inside `0..mediaDurationMs` and the segment keeps at least
 * `MIN_ITEM_MS`. A still only changes its length.
 */
export const trimSegment = <T extends MediaSegment>(
  segment: T,
  edge: SegmentEdge,
  deltaMs: number,
  mediaDurationMs: number,
  still: boolean
): T => {
  if (!Number.isFinite(deltaMs) || deltaMs === 0) {
    return segment;
  }
  if (still) {
    const length = segmentDuration(segment);
    const next = edge === "start" ? length - deltaMs : length + deltaMs;
    return fitFades({
      ...segment,
      sourceStart: 0,
      sourceEnd: Math.max(MIN_ITEM_MS, next),
      speed: 1,
    });
  }
  const minSource = MIN_ITEM_MS * segment.speed;
  const shift = deltaMs * segment.speed;
  // On a reversed segment the left edge is the end of the source range.
  const movesSourceStart = (edge === "start") !== Boolean(segment.reversed);
  if (movesSourceStart) {
    const direction = segment.reversed ? -1 : 1;
    const target = segment.sourceStart + shift * direction;
    const upper = Math.max(0, segment.sourceEnd - minSource);
    return fitFades({ ...segment, sourceStart: clamp(target, 0, upper) });
  }
  const direction = segment.reversed ? -1 : 1;
  const target = segment.sourceEnd + shift * direction;
  const lower = segment.sourceStart + minSource;
  return fitFades({
    ...segment,
    sourceEnd: clamp(target, lower, Math.max(lower, mediaDurationMs)),
  });
};

/** Changes the speed; the source range stays, so the length changes. Stills keep 1. */
export const setSegmentSpeed = <T extends MediaSegment>(
  segment: T,
  speed: number,
  still: boolean
): T => {
  if (still || !Number.isFinite(speed)) {
    return segment;
  }
  return fitFades({
    ...segment,
    speed: clamp(speed, MIN_CLIP_SPEED, MAX_CLIP_SPEED),
  });
};

const clampTransform = (transform: ClipTransform): ClipTransform => ({
  ...transform,
  scale: clamp(transform.scale, MIN_TRANSFORM_SCALE, MAX_TRANSFORM_SCALE),
  opacity: clamp(transform.opacity, 0, 1),
  rotation: ((((transform.rotation + 180) % 360) + 360) % 360) - 180,
  ...(transform.crop
    ? {
        crop: {
          left: clamp(transform.crop.left, 0, 0.9),
          top: clamp(transform.crop.top, 0, 0.9),
          right: clamp(transform.crop.right, 0, 0.9 - transform.crop.left),
          bottom: clamp(transform.crop.bottom, 0, 0.9 - transform.crop.top),
        },
      }
    : {}),
});

const clampAdjust = (adjust: ColorAdjust): ColorAdjust => ({
  brightness: clamp(adjust.brightness, -1, 1),
  contrast: clamp(adjust.contrast, -1, 1),
  saturation: clamp(adjust.saturation, -1, 1),
  hue: clamp(adjust.hue, -180, 180),
  blur: clamp(adjust.blur, 0, 1),
});

const clampFilter = (filter: FilterSetting): FilterSetting => ({
  preset: filter.preset,
  intensity: clamp(filter.intensity, 0, 1),
});

/** Properties of a segment the inspector changes (not its range). */
export type SegmentPatch = Partial<
  Pick<
    MediaSegment,
    | "volume"
    | "muted"
    | "fadeInMs"
    | "fadeOutMs"
    | "reversed"
    | "transform"
    | "adjust"
    | "filter"
  >
>;

/**
 * Applies inspector changes with every value kept in range. A key whose
 * value is `undefined` removes the property (back to its default).
 */
export const patchSegment = <T extends MediaSegment>(
  segment: T,
  patch: SegmentPatch
): T => {
  const cleared = new Set(
    Object.entries(patch)
      .filter(([, value]) => value === undefined)
      .map(([key]) => key)
  );
  const next = Object.fromEntries(
    Object.entries(segment).filter(([key]) => !cleared.has(key))
  ) as T;
  if (patch.volume !== undefined) {
    next.volume = clamp(patch.volume, 0, MAX_VOLUME);
  }
  if (patch.muted !== undefined) {
    next.muted = patch.muted;
  }
  if (patch.reversed !== undefined) {
    next.reversed = patch.reversed;
  }
  if (patch.fadeInMs !== undefined) {
    next.fadeInMs = Math.max(0, patch.fadeInMs || 0);
  }
  if (patch.fadeOutMs !== undefined) {
    next.fadeOutMs = Math.max(0, patch.fadeOutMs || 0);
  }
  if (patch.transform !== undefined) {
    next.transform = clampTransform(patch.transform);
  }
  if (patch.adjust !== undefined) {
    next.adjust = clampAdjust(patch.adjust);
  }
  if (patch.filter !== undefined) {
    next.filter = clampFilter(patch.filter);
  }
  return fitFades(next);
};
