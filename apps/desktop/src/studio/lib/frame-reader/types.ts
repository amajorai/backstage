// The interface every frame reader of the exporter implements.

export interface ReaderFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
}

export interface FrameReader {
  readonly kind: "decoder" | "seek";
  /**
   * The frame shown at `mediaMs` (the track's own clock, clamped to the
   * track). The picture is valid until the next call or `close`. Calls must
   * not overlap.
   */
  frameAt: (mediaMs: number) => Promise<ReaderFrame>;
  close: () => void;
}

export interface ReaderTrackInfo {
  fps: number;
  durationMs: number;
}
