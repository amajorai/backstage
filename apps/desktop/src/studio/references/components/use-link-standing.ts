// Where a video that was added as a link stands, in words for its row.

import { formatRecordingDuration } from "@/studio/lib/recording-library";
import { useWatchConsentStore } from "@/studio/references/links/watch-consent";
import type { WaitReason } from "@/studio/references/links/watch-video";
import { useReadingStore } from "@/studio/references/reading-store";
import { needsFile } from "@/studio/references/reference-actions";
import type { VideoReference } from "@/studio/references/types";

export interface LinkStanding {
  text: string;
  /** Its own file would help here. */
  offerFile: boolean;
  /** It is in the line for Gemini, so it can be stopped. */
  underway: boolean;
}

const WAITS_FOR: Record<WaitReason, string> = {
  choice: "Waits until you let Gemini watch it",
  key: "Waits for your Gemini key",
  minute: "Waits for Google's limit",
  day: "Waits for Google's limit",
  offline: "Waits for the internet",
  busy: "Waits for Google",
};

const settled = (text: string, offerFile: boolean): LinkStanding => ({
  text,
  offerFile,
  underway: false,
});

/** Null for a video file. */
export const useLinkStanding = (
  reference: VideoReference
): LinkStanding | null => {
  const agreed = useWatchConsentStore((state) => state.choice === "agreed");
  const watching = useReadingStore((state) => state.watching === reference.id);
  const pausedBy = useReadingStore((state) => state.linksPaused?.reason);
  const { source, status, problem, durationMs } = reference;
  if (source.type === "file") {
    return null;
  }
  if (needsFile(reference)) {
    return settled(
      "Nothing can watch this site from here. Add the file.",
      true
    );
  }
  if (status === "ready") {
    return settled(
      `${formatRecordingDuration(durationMs ?? 0)}, watched by Gemini`,
      false
    );
  }
  if (status === "failed") {
    return settled(problem ?? "Gemini could not watch this video.", true);
  }
  if (watching) {
    return {
      text: "Gemini is watching this video",
      offerFile: false,
      underway: true,
    };
  }
  if (!agreed) {
    return settled(WAITS_FOR.choice, true);
  }
  return {
    text: pausedBy ? WAITS_FOR[pausedBy] : "Waiting to be watched",
    offerFile: pausedBy !== undefined,
    underway: true,
  };
};
