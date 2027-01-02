// When the capture toolbar window is given a new size. Pure, so the one rule
// that matters can be tested: a hidden window is never sized, because a new
// size also shows the window.

import type { HudAnchor } from "@/studio/lib/capture-native";

export interface HudSizeReport {
  /** The window is on screen, or is about to be for a screenshot. */
  wanted: boolean;
  anchor: HudAnchor;
  width: number;
  height: number;
}

/** What was sent last; empty after the window was hidden. */
export type HudSizeKey = string;

/**
 * The key of the size to send now, the last key when nothing is to be sent,
 * or an empty one while the window is hidden.
 */
export const nextHudSize = (
  { wanted, anchor, width, height }: HudSizeReport,
  last: HudSizeKey
): HudSizeKey => {
  if (!wanted) {
    return "";
  }
  return width === 0 || height === 0 ? last : `${anchor}:${width}x${height}`;
};
