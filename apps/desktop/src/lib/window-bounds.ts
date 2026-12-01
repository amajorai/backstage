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

/** The part of a Tauri `Window` the bounds are read from. */
export interface BoundsSource {
  outerPosition: () => Promise<{ x: number; y: number }>;
  innerSize: () => Promise<{ width: number; height: number }>;
  scaleFactor: () => Promise<number>;
}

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
