import { clamp } from "@/studio/lib/math";

export type Orientation = "horizontal" | "vertical";

const PAGE_KEYS = ["PageUp", "PageDown"];
const ARROW_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
/** Keys that move toward 0; vertical sliders count down from the top. */
const DECREASE_KEYS: Record<Orientation, string[]> = {
  horizontal: ["ArrowLeft", "PageUp"],
  vertical: ["ArrowUp", "PageUp"],
};

interface SliderKey {
  key: string;
  shiftKey: boolean;
}

/**
 * The slider value (0 to 100) after a key press, or null when the key does
 * not move the slider. Home and End jump to the ends; Page keys and
 * Shift+Arrow move ten steps; arrows move one step.
 */
export function nextSliderValue(
  { key, shiftKey }: SliderKey,
  current: number,
  step: number,
  orientation: Orientation
): number | null {
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return 100;
  }
  const isPageKey = PAGE_KEYS.includes(key);
  if (!(isPageKey || ARROW_KEYS.includes(key))) {
    return null;
  }
  const multiplier = isPageKey || shiftKey ? 10 : 1;
  const direction = DECREASE_KEYS[orientation].includes(key) ? -1 : 1;
  return clamp(current + step * multiplier * direction, 0, 100);
}

/** Pointer position along the slider as a 0 to 100 percentage. */
export function pointerToPercent(
  point: { clientX: number; clientY: number },
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  orientation: Orientation
): number {
  const isVertical = orientation === "vertical";
  const position = isVertical
    ? point.clientY - rect.top
    : point.clientX - rect.left;
  const size = isVertical ? rect.height : rect.width;
  return clamp((position / size) * 100, 0, 100);
}
