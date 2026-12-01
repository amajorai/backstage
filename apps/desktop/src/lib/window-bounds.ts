// The window bounds saved in settings.json ("Remember window size and
// position"), in logical pixels. They are restored with `setPosition`, which
// takes the OUTER position, and `setSize`, which takes the INNER size, so
// they are read the same way. The outer size also counts the frame and the
// invisible resize borders, and saving it grew the window on every start.

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A monitor's rectangle in physical pixels, as `availableMonitors` reports it. */
export interface MonitorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of a Tauri `Window` the bounds are read from. */
export interface BoundsSource {
  outerPosition: () => Promise<{ x: number; y: number }>;
  innerSize: () => Promise<{ width: number; height: number }>;
  scaleFactor: () => Promise<number>;
}

/** Smallest window worth restoring; a minimized window reports less. */
const MIN_RESTORABLE_SIZE = 200;
/** Height of the strip at the top of the window that the user drags it by. */
const DRAG_STRIP_HEIGHT = 32;
/** How much of that strip has to be on a monitor, across and down. */
const MIN_VISIBLE_WIDTH = 120;
const MIN_VISIBLE_HEIGHT = 16;

/** Reads the bounds in the units `setPosition` and `setSize` restore them in. */
export const readWindowBounds = async (
  win: BoundsSource
): Promise<WindowBounds> => {
  const [position, size, scale] = await Promise.all([
    win.outerPosition(),
    win.innerSize(),
    win.scaleFactor(),
  ]);
  return {
    x: position.x / scale,
    y: position.y / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
};

/**
 * True for bounds that describe a real, usable window. settings.json is a
 * file on disk, so the value can be anything; a minimized window on Windows
 * reports a position of -32000 and a size of nothing.
 */
export const isUsableBounds = (value: unknown): value is WindowBounds => {
  if (typeof value !== "object" || value === null) return false;
  const { x, y, width, height } = value as Record<string, unknown>;
  return (
    [x, y, width, height].every(
      (n) => typeof n === "number" && Number.isFinite(n)
    ) &&
    (width as number) >= MIN_RESTORABLE_SIZE &&
    (height as number) >= MIN_RESTORABLE_SIZE
  );
};

/**
 * The saved size, no larger than the biggest connected monitor. A huge value
 * in settings.json would otherwise ask for a window that no screen can show.
 * Sizes are logical; `scale` turns the monitors' physical pixels into them.
 * With no monitor reported the size is returned as it is.
 */
export const fitSizeToMonitors = (
  bounds: WindowBounds,
  scale: number,
  monitors: readonly MonitorRect[]
): { width: number; height: number } => {
  if (monitors.length === 0 || !(scale > 0)) {
    return { width: bounds.width, height: bounds.height };
  }
  const maxWidth = Math.max(...monitors.map((m) => m.width)) / scale;
  const maxHeight = Math.max(...monitors.map((m) => m.height)) / scale;
  return {
    width: Math.min(bounds.width, maxWidth),
    height: Math.min(bounds.height, maxHeight),
  };
};

/**
 * True when a window restored to `bounds` could still be grabbed and moved:
 * part of the strip along its top lies on one of the monitors. A saved
 * position can point at a monitor that is no longer plugged in, and a window
 * placed there cannot be reached with the mouse.
 *
 * `scale` is the window's current scale factor, the one `setPosition` uses to
 * turn the logical position into physical pixels.
 */
export const isReachablePosition = (
  bounds: WindowBounds,
  scale: number,
  monitors: readonly MonitorRect[]
): boolean => {
  const left = bounds.x * scale;
  const top = bounds.y * scale;
  const right = left + bounds.width * scale;
  const bottom = top + DRAG_STRIP_HEIGHT * scale;
  const needWidth = Math.min(MIN_VISIBLE_WIDTH, bounds.width) * scale;
  const needHeight = MIN_VISIBLE_HEIGHT * scale;

  return monitors.some((monitor) => {
    const visibleWidth =
      Math.min(right, monitor.x + monitor.width) - Math.max(left, monitor.x);
    const visibleHeight =
      Math.min(bottom, monitor.y + monitor.height) - Math.max(top, monitor.y);
    return visibleWidth >= needWidth && visibleHeight >= needHeight;
  });
};
