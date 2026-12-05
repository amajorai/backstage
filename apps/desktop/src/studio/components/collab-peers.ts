// The people of a collaboration session as the video editor draws them: one
// entry per person with a name, initials, a colour and a playhead. The peer
// list in the header and the playheads on the timeline both read these, so a
// person has the same colour in both places.

import { useMemo } from "react";
import {
  peerColors,
  peerInitials,
  peerName,
  presencePlayheadMs,
  textColorOn,
} from "@/collab/peer-display";
import { outputDuration } from "@/studio/lib/timeline";
import {
  type EditorCollabView,
  useVideoEditor,
} from "@/studio/stores/video-editor-store";

export interface CollabPerson {
  peerId: string;
  name: string;
  initials: string;
  /** Avatar and playhead colour (hex). */
  color: string;
  /** Text colour that reads on `color`. */
  textColor: string;
  isSelf: boolean;
  /** Playhead in output time, null when unknown (always null for this user). */
  playheadMs: number | null;
}

/** This user first, then the others in roster order. */
export const collabPeople = (
  view: EditorCollabView,
  durationMs: number
): CollabPerson[] => {
  const colors = peerColors(view.self, view.peers);
  const person = (
    peerId: string,
    name: string,
    isSelf: boolean,
    playheadMs: number | null
  ): CollabPerson => {
    const color = colors.get(peerId) ?? "#888888";
    return {
      peerId,
      name: peerName(name),
      initials: peerInitials(name),
      color,
      textColor: textColorOn(color),
      isSelf,
      playheadMs,
    };
  };
  return [
    person(view.self.peerId, view.self.user.name, true, null),
    ...view.peers.map((peer) =>
      person(
        peer.peerId,
        peer.user.name,
        false,
        presencePlayheadMs(peer.presence, durationMs)
      )
    ),
  ];
};

/** The people of the editor's session; empty when there is none (solo). */
export const useCollabPeople = (): CollabPerson[] => {
  const view = useVideoEditor((state) => state.collab);
  const clips = useVideoEditor((state) => state.edit.clips);
  return useMemo(
    () => (view ? collabPeople(view, outputDuration(clips)) : []),
    [view, clips]
  );
};
