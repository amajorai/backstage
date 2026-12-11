/** Horizontal space before 0:00 on every timeline row (CSS px). */
export const TIMELINE_START_PX = 12;

/** Row heights (CSS px). The label column and the tracks share them. */
export const RULER_HEIGHT_PX = 24;
export const CLIP_TRACK_HEIGHT_PX = 64;
export const ZOOM_TRACK_HEIGHT_PX = 40;
export const AUDIO_TRACK_HEIGHT_PX = 40;
/** A lane of titles or other items on an overlay or audio track. */
export const ITEM_TRACK_HEIGHT_PX = 36;

export const msToPx = (ms: number, pxPerSecond: number): number =>
  (ms / 1000) * pxPerSecond;

export const pxToMs = (px: number, pxPerSecond: number): number =>
  (px / Math.max(1e-6, pxPerSecond)) * 1000;

/** Output time under a pointer, measured against the scrolling content element. */
export const timeAtClientX = (
  clientX: number,
  content: HTMLElement,
  pxPerSecond: number
): number => {
  const rect = content.getBoundingClientRect();
  return pxToMs(clientX - rect.left - TIMELINE_START_PX, pxPerSecond);
};
