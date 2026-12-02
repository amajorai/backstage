import type { KeyboardEvent, MouseEvent } from "react";
import { useEffect, useRef } from "react";
import { clamp } from "@/studio/lib/math";
import { releaseVideo } from "@/studio/lib/media-element";
import { useVideoEditor } from "@/studio/stores/video-editor-store";

/** Arrow keys move the point by this fraction of the frame. */
const KEY_STEP = 0.02;

interface ZoomFocusPickerProps {
  /** Source time of the still frame to show. */
  sourceMs: number;
  x: number;
  y: number;
  onPick: (x: number, y: number) => void;
}

/**
 * A still frame of the screen recording. Click it (or use the arrow keys) to
 * choose the point a fixed zoom centres on.
 */
export const ZoomFocusPicker = ({
  sourceMs,
  x,
  y,
  onPick,
}: ZoomFocusPickerProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const displayUrl = useVideoEditor((state) => state.media.display);
  const display = useVideoEditor((state) => state.project.sources.display);
  const mediaSeconds = Math.max(0, (sourceMs - display.offsetMs) / 1000);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const seek = () => {
      video.currentTime = mediaSeconds;
    };
    if (video.readyState >= 1) {
      seek();
      return;
    }
    video.addEventListener("loadedmetadata", seek, { once: true });
    return () => video.removeEventListener("loadedmetadata", seek);
  }, [mediaSeconds]);

  useEffect(() => {
    const video = videoRef.current;
    return () => {
      if (video) {
        releaseVideo(video);
      }
    };
  }, []);

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    onPick(
      clamp((event.clientX - rect.left) / rect.width, 0, 1),
      clamp((event.clientY - rect.top) / rect.height, 0, 1)
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const move = moves[event.key];
    if (!move) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onPick(clamp(x + move[0], 0, 1), clamp(y + move[1], 0, 1));
  };

  return (
    <button
      aria-label={`Zoom focus point at ${Math.round(x * 100)}% across and ${Math.round(y * 100)}% down. Click the frame or use the arrow keys to move it.`}
      className="relative w-full cursor-crosshair overflow-hidden rounded-lg border border-border bg-black"
      onClick={onClick}
      onKeyDown={onKeyDown}
      style={{
        aspectRatio: `${display.width} / ${Math.max(1, display.height)}`,
      }}
      type="button"
    >
      <video
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        muted
        playsInline
        preload="auto"
        ref={videoRef}
        src={displayUrl}
        tabIndex={-1}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-amber-500/80 shadow"
        style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      />
    </button>
  );
};
