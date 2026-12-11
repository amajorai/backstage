import { memo } from "react";
import { useAiEditor } from "@/studio/ai/ai-editor-store";
import {
  CLIP_TRACK_HEIGHT_PX,
  msToPx,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";
import {
  sourceRangeToOutputRanges,
  type TimeRange,
} from "@/studio/lib/timeline";
import { useVideoEditor } from "@/studio/stores/video-editor-store";
import type { Clip } from "@/studio/types";

interface AiMarksOverlayProps {
  pxPerSecond: number;
  /** Top of the video lane in the timeline content (CSS px). */
  top: number;
}

interface Mark {
  key: string;
  left: number;
  width: number;
}

const marksOf = (
  prefix: string,
  ranges: readonly TimeRange[] | null,
  clips: readonly Clip[],
  pxPerSecond: number
): Mark[] => {
  const marks: Mark[] = [];
  for (const range of ranges ?? []) {
    for (const span of sourceRangeToOutputRanges(
      clips,
      range.start,
      range.end
    )) {
      const left = TIMELINE_START_PX + msToPx(span.start, pxPerSecond);
      marks.push({
        key: `${prefix}-${range.start}-${span.start}`,
        left,
        width: Math.max(1, msToPx(span.end - span.start, pxPerSecond)),
      });
    }
  }
  return marks;
};

/**
 * What the local AI would cut, drawn over the clip row: silences in red
 * stripes, filler words in amber. Source ranges are mapped to output time,
 * so the marks sit right after cuts and speed changes.
 */
const AiMarksOverlayView = ({ pxPerSecond, top }: AiMarksOverlayProps) => {
  const clips = useVideoEditor((state) => state.edit.clips);
  const silences = useAiEditor((state) => state.silences);
  const fillers = useAiEditor((state) => state.fillers);
  if (!(silences || fillers)) {
    return null;
  }
  const silenceMarks = marksOf("s", silences, clips, pxPerSecond);
  const fillerMarks = marksOf("f", fillers, clips, pxPerSecond);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute right-0 left-0 z-[5]"
      data-testid="ai-marks"
      style={{ top, height: CLIP_TRACK_HEIGHT_PX }}
    >
      {silenceMarks.map((mark) => (
        <div
          className="absolute top-1 bottom-1 rounded-sm border border-red-500/70 bg-[repeating-linear-gradient(135deg,rgba(239,68,68,0.45)_0_4px,rgba(239,68,68,0.18)_4px_8px)]"
          data-mark="silence"
          key={mark.key}
          style={{ left: mark.left, width: mark.width }}
        />
      ))}
      {fillerMarks.map((mark) => (
        <div
          className="absolute top-1 bottom-1 rounded-sm border border-amber-400/80 bg-amber-400/45"
          data-mark="filler"
          key={mark.key}
          style={{ left: mark.left, width: mark.width }}
        />
      ))}
    </div>
  );
};

export const AiMarksOverlay = memo(AiMarksOverlayView);
