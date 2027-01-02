// The zooms of an edit in a style: how close they go and how fast. It changes
// the zooms that are there and never adds one, since a style cannot know what
// is worth a closer look. Pure.

import type { ZoomRule } from "@/studio/presets/edit-style/types";
import {
  DEFAULT_ZOOM_EASE_MS,
  type VideoEdit,
  type ZoomSegment,
} from "@/studio/types";

/** The zooms of the user, not the closer shots the pace of a style put in. */
export const ownZooms = (edit: VideoEdit): ZoomSegment[] =>
  edit.zooms.filter(({ fromStyle }) => fromStyle !== true);

export const applyZoomRule = (
  edit: VideoEdit,
  { scale, easeMs }: ZoomRule
): VideoEdit => {
  if (edit.mainTrack?.zoomsLocked || ownZooms(edit).length === 0) {
    return edit;
  }
  // A slow push goes in slowly; on the way back it would keep the viewer.
  const easeOutMs = Math.min(easeMs, DEFAULT_ZOOM_EASE_MS);
  return {
    ...edit,
    zooms: edit.zooms.map((zoom) =>
      zoom.fromStyle ? zoom : { ...zoom, scale, easeInMs: easeMs, easeOutMs }
    ),
  };
};
