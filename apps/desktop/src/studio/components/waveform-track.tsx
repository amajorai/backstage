import { memo, useEffect, useRef, useState } from "react";
import { ClipAudioBlocks } from "@/studio/components/clip-audio-blocks";
import {
  AUDIO_TRACK_HEIGHT_PX,
  pxToMs,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { audioPeaks } from "@/studio/lib/native";
import { projectPath } from "@/studio/lib/project-storage";
import { outputToSource } from "@/studio/lib/timeline";
import { useVideoEditor } from "@/studio/stores/video-editor-store";
import type { Clip } from "@/studio/types";

const TRACK_HEIGHT_PX = AUDIO_TRACK_HEIGHT_PX;
/** Width of one bar and distance from one bar to the next (CSS px). */
const BAR_WIDTH_PX = 2;
const BAR_STEP_PX = 3;
/** Space kept above and below the tallest bar (CSS px). */
const BAR_INSET_PX = 6;
/**
 * A quiet recording is drawn up to this many times taller, so speech at a low
 * level is still a readable shape. Silence stays flat.
 */
const MAX_DISPLAY_GAIN = 6;
const MIN_BUCKETS = 200;
const MAX_BUCKETS = 4000;
/** One peak per this many milliseconds of audio. */
const MS_PER_BUCKET = 25;

interface WaveformTrackProps {
  pxPerSecond: number;
  /** Left edge and width of the part to draw (CSS px of content). */
  scrollLeft: number;
  viewportWidth: number;
  durationMs: number;
}

interface WaveSource {
  path: string;
  durationMs: number;
  offsetMs: number;
}

interface WaveformPaint {
  peaks: readonly number[];
  clips: readonly Clip[];
  pxPerSecond: number;
  scrollLeft: number;
  viewportWidth: number;
  durationMs: number;
  sourceDurationMs: number;
  sourceOffsetMs: number;
}

interface Bucket {
  index: number;
  /** The clip's volume there: 0 when it is muted. */
  gain: number;
}

/** The peak under a window x position, or null outside the audio. */
const bucketAt = (paint: WaveformPaint, x: number): Bucket | null => {
  const outputMs = pxToMs(
    paint.scrollLeft + x - TIMELINE_START_PX,
    paint.pxPerSecond
  );
  if (outputMs < 0 || outputMs > paint.durationMs) {
    return null;
  }
  const position = outputToSource(paint.clips, outputMs);
  if (!position) {
    return null;
  }
  const mediaMs = position.sourceMs - paint.sourceOffsetMs;
  if (mediaMs < 0 || mediaMs > paint.sourceDurationMs) {
    return null;
  }
  const { clip } = position;
  return {
    index: Math.min(
      paint.peaks.length - 1,
      Math.floor((mediaMs / paint.sourceDurationMs) * paint.peaks.length)
    ),
    gain: clip.muted ? 0 : (clip.volume ?? 1),
  };
};

/** Draws the bars of the visible window. The context is in CSS pixels. */
const paintWaveform = (
  context: CanvasRenderingContext2D,
  paint: WaveformPaint
): void => {
  const { peaks, scrollLeft, viewportWidth } = paint;
  context.clearRect(0, 0, viewportWidth, TRACK_HEIGHT_PX);
  context.fillStyle = "rgba(16, 185, 129, 0.75)";
  const middle = TRACK_HEIGHT_PX / 2;
  let loudest = 0;
  for (const value of peaks) {
    loudest = Math.max(loudest, value);
  }
  const gain = loudest > 0 ? Math.min(MAX_DISPLAY_GAIN, 1 / loudest) : 1;
  const reach = (middle - BAR_INSET_PX) * gain;
  // Bars sit on a grid of the content, not of the window, so they do not
  // shift when the window moves one scroll step.
  const firstBar = -(scrollLeft % BAR_STEP_PX);
  // One path for every bar: a fill per bar costs several times more.
  context.beginPath();
  for (let x = firstBar; x < viewportWidth; x += BAR_STEP_PX) {
    const from = bucketAt(paint, x);
    if (from === null) {
      continue;
    }
    // One bar covers several peaks when zoomed out: show the loudest.
    const to = Math.max(
      from.index,
      bucketAt(paint, x + BAR_STEP_PX)?.index ?? from.index
    );
    let peak = 0;
    for (let bucket = from.index; bucket <= to; bucket++) {
      peak = Math.max(peak, peaks[bucket] ?? 0);
    }
    // The bars follow the clip's volume, so a quieter clip looks quieter.
    const amplitude = Math.min(
      middle - 1,
      Math.max(1, peak * reach * from.gain)
    );
    context.rect(x, middle - amplitude, BAR_WIDTH_PX, amplitude * 2);
  }
  context.fill();
};

/**
 * The recording's sound lane: the waveform of the microphone (or system
 * audio, or the video's own sound) on the output timeline, with one block
 * per clip to select its sound. The row keeps its height while the peaks
 * load or when they cannot be read, and shows a flat line then.
 */
const WaveformTrackView = ({
  pxPerSecond,
  scrollLeft,
  viewportWidth,
  durationMs,
}: WaveformTrackProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const projectDir = useVideoEditor((state) => state.projectDir);
  const sources = useVideoEditor((state) => state.project.sources);
  const clips = useVideoEditor((state) => state.edit.clips);
  const laneMuted = useVideoEditor(
    (state) => state.edit.mainTrack?.muted === true
  );
  const [peaks, setPeaks] = useState<number[] | null>(null);

  let source: WaveSource | null = null;
  if (sources.microphone) {
    source = sources.microphone;
  } else if (sources.systemAudio) {
    source = sources.systemAudio;
  } else if (sources.display.hasAudio) {
    source = sources.display;
  }
  const sourcePath = source?.path ?? null;
  const sourceDurationMs = source?.durationMs ?? 0;
  const sourceOffsetMs = source?.offsetMs ?? 0;

  useEffect(() => {
    if (!sourcePath || sourceDurationMs <= 0) {
      setPeaks(null);
      return;
    }
    let cancelled = false;
    const buckets = Math.round(
      Math.min(
        MAX_BUCKETS,
        Math.max(MIN_BUCKETS, sourceDurationMs / MS_PER_BUCKET)
      )
    );
    const load = async () => {
      try {
        const path = await projectPath(projectDir, sourcePath);
        const values = await audioPeaks({ path, buckets });
        if (!cancelled) {
          setPeaks(values.length > 0 ? values : null);
        }
      } catch {
        // Optional track: no peaks, no waveform.
        if (!cancelled) {
          setPeaks(null);
        }
      }
    };
    load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectDir, sourcePath, sourceDurationMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!(canvas && peaks) || viewportWidth <= 0) {
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewportWidth * ratio);
    const height = Math.round(TRACK_HEIGHT_PX * ratio);
    // Setting the size reallocates the canvas: only when it really changed.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    paintWaveform(context, {
      peaks,
      clips,
      pxPerSecond,
      scrollLeft,
      viewportWidth,
      durationMs,
      sourceDurationMs,
      sourceOffsetMs,
    });
  }, [
    peaks,
    clips,
    pxPerSecond,
    scrollLeft,
    viewportWidth,
    durationMs,
    sourceDurationMs,
    sourceOffsetMs,
  ]);

  return (
    <div
      className={`relative w-full ${laneMuted ? "opacity-45" : ""}`}
      data-track="audio"
      style={{ height: TRACK_HEIGHT_PX }}
    >
      {!peaks && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-px bg-emerald-500/40"
          style={{
            left: TIMELINE_START_PX,
            width: Math.max(0, (durationMs / 1000) * pxPerSecond),
          }}
        />
      )}
      <canvas
        aria-label="Audio waveform"
        className="pointer-events-none absolute top-0"
        hidden={!peaks}
        ref={canvasRef}
        role="img"
        style={{
          left: scrollLeft,
          width: viewportWidth,
          height: TRACK_HEIGHT_PX,
        }}
      />
      <ClipAudioBlocks clips={clips} pxPerSecond={pxPerSecond} />
    </div>
  );
};

export const WaveformTrack = memo(WaveformTrackView);
