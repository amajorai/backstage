/**
 * The floating islands are frosted glass (backdrop blur). On a slow GPU the
 * blur can cost frames, so once at start-up the app times about a second of
 * frames and, if they are slow, turns the islands into a solid tint by
 * setting `data-glass="solid"` on the root element (see islands.css).
 */

/** Frames timed before the check decides. */
export const GLASS_SAMPLE_FRAMES = 60;

/** A median frame longer than this (about 40 fps) counts as slow. */
export const SLOW_FRAME_MS = 25;

export type GlassMode = "glass" | "solid";

/**
 * Picks the island look from frame times in milliseconds. The median is used,
 * so one long frame (a tab opening, a font loading) does not decide it.
 */
export function pickGlassMode(frameTimes: readonly number[]): GlassMode {
  const times = frameTimes.filter((t) => Number.isFinite(t) && t > 0);
  if (times.length < 10) {
    return "glass";
  }
  const sorted = [...times].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  return median > SLOW_FRAME_MS ? "solid" : "glass";
}

/** Times the first frames after start-up and sets the island look once. */
export function startGlassCheck(root: HTMLElement = document.documentElement) {
  if (typeof requestAnimationFrame !== "function") {
    return;
  }
  const times: number[] = [];
  let last = 0;
  const step = (now: number) => {
    if (last > 0) {
      times.push(now - last);
    }
    last = now;
    if (times.length < GLASS_SAMPLE_FRAMES) {
      requestAnimationFrame(step);
      return;
    }
    // A hidden window throttles frames, which says nothing about the GPU.
    if (document.visibilityState === "visible") {
      root.dataset.glass = pickGlassMode(times);
    }
  };
  requestAnimationFrame(step);
}
