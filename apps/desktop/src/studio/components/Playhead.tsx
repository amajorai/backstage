import { memo, useRef } from "react";
import {
  msToPx,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import { usePlayheadEffect } from "@/studio/components/use-playhead-effect";

interface PlayheadProps {
  pxPerSecond: number;
}

/**
 * Vertical line over every timeline row at the playhead. It is moved with a
 * transform on a layer of its own, so playback neither renders React nor
 * repaints the rows under it.
 */
export const Playhead = memo(({ pxPerSecond }: PlayheadProps) => {
  const ref = useRef<HTMLDivElement>(null);
  usePlayheadEffect((playheadMs) => {
    const element = ref.current;
    if (element) {
      const left = TIMELINE_START_PX + msToPx(playheadMs, pxPerSecond);
      element.style.transform = `translate3d(${left}px, 0, 0)`;
    }
  });
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-px bg-red-500 will-change-transform"
      ref={ref}
    >
      <div className="absolute top-0 -left-[5px] h-3 w-[11px] rounded-t-sm rounded-b-full bg-red-500 shadow-sm" />
    </div>
  );
});
Playhead.displayName = "Playhead";
