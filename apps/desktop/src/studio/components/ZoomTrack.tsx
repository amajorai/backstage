import { type MouseEvent, memo } from "react";
import {
  timeAtClientX,
  ZOOM_TRACK_HEIGHT_PX,
} from "@/studio/components/timeline-geometry";
import { ZoomItem } from "@/studio/components/ZoomItem";
import { sourceRangeToOutputRanges } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

interface ZoomTrackProps {
  pxPerSecond: number;
}

/**
 * Zoom segments (kept in source time) drawn on the output timeline. Double
 * click an empty spot to add a zoom there.
 */
const ZoomTrackView = ({ pxPerSecond }: ZoomTrackProps) => {
  const store = useVideoEditorStore();
  const zooms = useVideoEditor((state) => state.edit.zooms);
  const clips = useVideoEditor((state) => state.edit.clips);
  const selection = useVideoEditor((state) => state.selection);
  const enabled = useVideoEditor((state) => state.edit.zoom.enabled);

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    const state = store.getState();
    state.setPlaying(false);
    state.setPlayhead(
      timeAtClientX(event.clientX, event.currentTarget, pxPerSecond)
    );
    state.addZoomAtPlayhead();
  };

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: double click is a mouse shortcut; the Z key and the "Zoom" button add a zoom too.
    // biome-ignore lint/a11y/useSemanticElements: a timeline row of zoom segments is a group, not a form fieldset.
    <div
      aria-label="Zooms"
      className={`relative w-full ${enabled ? "" : "opacity-50"}`}
      data-track="zooms"
      onDoubleClick={onDoubleClick}
      role="group"
      style={{ height: ZOOM_TRACK_HEIGHT_PX }}
    >
      {zooms.map((zoom) => (
        <ZoomItem
          clips={clips}
          key={zoom.id}
          pxPerSecond={pxPerSecond}
          ranges={sourceRangeToOutputRanges(clips, zoom.start, zoom.end)}
          selected={selection?.kind === "zoom" && selection.id === zoom.id}
          zoom={zoom}
        />
      ))}
    </div>
  );
};

export const ZoomTrack = memo(ZoomTrackView);
