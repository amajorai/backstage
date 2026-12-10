// A caption style drawn with sample words through the same `drawCaption` as
// the video preview and the export, so it always matches them. Shows a still
// picture; plays the animation in a loop while the pointer is over it (or
// over its row, for a preset), and once shortly after the style changes when
// `replayOnChange` is set. Never animates with reduced motion turned on.

import "@/studio/lib/caption-font-faces";
import { useEffect, useRef } from "react";
import { loadCaptionFont } from "@/studio/lib/caption-fonts";
import type { CaptionFrame } from "@/studio/lib/caption-layout";
import {
  sampleCue,
  sampleFrameAt,
  sampleLoopMs,
  stillSampleFrame,
} from "@/studio/lib/caption-sample";
import { type CaptionLook, drawCaption } from "@/studio/lib/compositor-caption";

/** Wait after the last change before the animation replays (ms). */
const REPLAY_DELAY_MS = 300;

interface CaptionStylePreviewProps {
  look: CaptionLook;
  /** Sample words; keep the array stable (a module constant). */
  words: readonly string[];
  /** Size of the pretend video, in drawing units. */
  width: number;
  height: number;
  /** Shown size in CSS pixels (default: the drawing size). */
  cssWidth?: number;
  cssHeight?: number;
  /** Play while the pointer is over the canvas, or over its list row. */
  hoverRoot?: "self" | "row";
  replayOnChange?: boolean;
  className?: string;
}

const paintBackdrop = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
) => {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#71717a");
  gradient.addColorStop(1, "#27272a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
};

export const CaptionStylePreview = ({
  look,
  words,
  width,
  height,
  cssWidth,
  cssHeight,
  hoverRoot = "self",
  replayOnChange = false,
  className,
}: CaptionStylePreviewProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const firstRun = useRef(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!(canvas && ctx)) {
      return;
    }
    const ratio =
      (window.devicePixelRatio || 1) * ((cssWidth ?? width) / width);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const cue = sampleCue(words);
    const still = stillSampleFrame(words, look.reveal);
    const reduceMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let animation = 0;
    let started = 0;
    let hovering = false;
    let cancelled = false;

    const paint = (frame: CaptionFrame | null) => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      paintBackdrop(ctx, width, height);
      if (frame) {
        drawCaption(
          ctx,
          { outputWidth: width, outputHeight: height },
          look,
          frame
        );
      }
    };
    const stop = () => {
      cancelAnimationFrame(animation);
      animation = 0;
      paint(still);
    };
    const tick = (now: number) => {
      const elapsed = now - started;
      if (!hovering && elapsed >= sampleLoopMs(cue)) {
        stop();
        return;
      }
      paint(sampleFrameAt(cue, elapsed));
      animation = requestAnimationFrame(tick);
    };
    const play = () => {
      if (reduceMotion || animation !== 0 || cancelled) {
        return;
      }
      started = performance.now();
      animation = requestAnimationFrame(tick);
    };

    const root =
      hoverRoot === "row" ? (canvas.closest("li") ?? canvas) : canvas;
    const onEnter = () => {
      hovering = true;
      play();
    };
    const onLeave = () => {
      hovering = false;
      stop();
    };
    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("pointerleave", onLeave);

    paint(still);
    // The face may still be loading: paint again once it can be drawn.
    loadCaptionFont(look).then(() => {
      if (!(cancelled || animation)) {
        paint(still);
      }
    });
    const replay =
      replayOnChange && !firstRun.current
        ? window.setTimeout(play, REPLAY_DELAY_MS)
        : 0;
    firstRun.current = false;

    return () => {
      cancelled = true;
      window.clearTimeout(replay);
      cancelAnimationFrame(animation);
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, [look, words, width, height, cssWidth, hoverRoot, replayOnChange]);

  return (
    <canvas
      className={className}
      ref={canvasRef}
      style={
        cssWidth === undefined
          ? undefined
          : {
              width: cssWidth,
              height: cssHeight ?? cssWidth * (height / width),
            }
      }
    />
  );
};
