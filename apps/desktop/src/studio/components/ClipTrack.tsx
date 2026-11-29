import { memo } from "react";
import { ClipItem } from "@/studio/components/ClipItem";
import { CLIP_TRACK_HEIGHT_PX } from "@/studio/components/timeline-geometry";
import { clipOutputDuration } from "@/studio/lib/timeline";
import { useVideoEditor } from "@/studio/stores/video-editor-store";

interface ClipTrackProps {
  pxPerSecond: number;
}

/** The kept pieces of the recording, in output order. */
const ClipTrackView = ({ pxPerSecond }: ClipTrackProps) => {
  const clips = useVideoEditor((state) => state.edit.clips);
  const selection = useVideoEditor((state) => state.selection);
  const fps = useVideoEditor((state) => state.project.sources.display.fps);

  let elapsedMs = 0;
  const items = clips.map((clip, index) => {
    const start = elapsedMs;
    elapsedMs += clipOutputDuration(clip);
    return { clip, index, start };
  });

  return (
    <ul
      aria-label="Clips"
      className="relative w-full"
      data-track="clips"
      style={{ height: CLIP_TRACK_HEIGHT_PX }}
    >
      {items.map(({ clip, index, start }) => (
        <li className="contents" key={clip.id}>
          <ClipItem
            clip={clip}
            fps={fps}
            index={index}
            outputStartMs={start}
            pxPerSecond={pxPerSecond}
            selected={selection?.kind === "clip" && selection.id === clip.id}
          />
        </li>
      ))}
    </ul>
  );
};

export const ClipTrack = memo(ClipTrackView);
