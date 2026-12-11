// The lanes of the timeline, top to bottom, with the label and the switches
// of each lane's header: overlay tracks (titles first, the top of the stack
// first), the video, the zooms, the recording's sound and the audio tracks.
// Pure, so the order and the flags behind every switch are tested.

import {
  AUDIO_TRACK_HEIGHT_PX,
  CLIP_TRACK_HEIGHT_PX,
  ITEM_TRACK_HEIGHT_PX,
  ZOOM_TRACK_HEIGHT_PX,
} from "@/studio/components/timeline-geometry";
import type { MainTrackFlags, Track } from "@/studio/types";

export type LaneKind = "overlay" | "video" | "zoom" | "sound" | "audio";

/** A switch in a lane header. */
export type LaneSwitch = "hide" | "mute" | "lock";

export interface TimelineLane {
  /** Stable React key. */
  key: string;
  kind: LaneKind;
  /** Track id for `overlay` and `audio` lanes, else null. */
  trackId: string | null;
  label: string;
  height: number;
  /** Switches the header shows, in order. */
  switches: readonly LaneSwitch[];
  hidden: boolean;
  muted: boolean;
  locked: boolean;
}

const isTitleTrack = (track: Track): boolean =>
  track.items.length > 0 && track.items.every((item) => item.type === "text");

/** "Titles 1", "Titles 2"... numbered when there is more than one. */
const numbered = (base: string, index: number, count: number): string =>
  count > 1 ? `${base} ${index + 1}` : base;

const overlayLanes = (tracks: readonly Track[]): TimelineLane[] => {
  // The last track draws on top, so it is the top lane.
  const overlays = tracks.filter((track) => track.kind === "overlay").reverse();
  const titles = overlays.filter(isTitleTrack);
  const others = overlays.filter((track) => !isTitleTrack(track));
  return overlays.map((track) => {
    const group = isTitleTrack(track) ? titles : others;
    const base = isTitleTrack(track) ? "Titles" : "Overlay";
    return {
      key: `track-${track.id}`,
      kind: "overlay",
      trackId: track.id,
      label:
        track.name?.trim() ||
        numbered(base, group.indexOf(track), group.length),
      height: ITEM_TRACK_HEIGHT_PX,
      // Titles have no sound; pictures on an overlay can (a video).
      switches: isTitleTrack(track)
        ? ["hide", "lock"]
        : ["hide", "mute", "lock"],
      hidden: track.hidden === true,
      muted: track.muted === true,
      locked: track.locked === true,
    };
  });
};

/** What the lanes are made from: parts of the edit. */
export interface LaneSource {
  tracks?: readonly Track[];
  mainTrack?: MainTrackFlags;
  /** `edit.zoom.enabled`. */
  zoomEnabled: boolean;
  /** The recording has a sound source: the lane of the clips' sound shows. */
  hasSound: boolean;
}

/** Every lane of the timeline, top to bottom. */
export const timelineLanes = ({
  tracks = [],
  mainTrack: main = {},
  zoomEnabled,
  hasSound,
}: LaneSource): TimelineLane[] => {
  const lanes: TimelineLane[] = [
    ...overlayLanes(tracks),
    {
      key: "video",
      kind: "video",
      trackId: null,
      label: "Video",
      height: CLIP_TRACK_HEIGHT_PX,
      switches: ["hide", "lock"],
      hidden: main.hidden === true,
      muted: false,
      locked: main.locked === true,
    },
    {
      key: "zoom",
      kind: "zoom",
      trackId: null,
      label: "Zoom",
      height: ZOOM_TRACK_HEIGHT_PX,
      switches: ["hide", "lock"],
      hidden: !zoomEnabled,
      muted: false,
      locked: main.zoomsLocked === true,
    },
  ];
  const audioTracks = tracks.filter((track) => track.kind === "audio");
  const soundLanes = hasSound ? 1 : 0;
  if (hasSound) {
    lanes.push({
      key: "sound",
      kind: "sound",
      trackId: null,
      label: numbered("Audio", 0, audioTracks.length + 1),
      height: AUDIO_TRACK_HEIGHT_PX,
      switches: ["mute", "lock"],
      hidden: false,
      muted: main.muted === true,
      locked: main.audioLocked === true,
    });
  }
  for (const [index, track] of audioTracks.entries()) {
    lanes.push({
      key: `track-${track.id}`,
      kind: "audio",
      trackId: track.id,
      label:
        track.name?.trim() ||
        numbered("Audio", index + soundLanes, audioTracks.length + soundLanes),
      height: AUDIO_TRACK_HEIGHT_PX,
      switches: ["mute", "lock"],
      hidden: false,
      muted: track.muted === true,
      locked: track.locked === true,
    });
  }
  return lanes;
};

/** Distance from the top of the lanes (under the ruler) to a lane. */
export const laneTop = (
  lanes: readonly TimelineLane[],
  kind: LaneKind
): number => {
  let top = 0;
  for (const lane of lanes) {
    if (lane.kind === kind) {
      return top;
    }
    top += lane.height;
  }
  return top;
};
