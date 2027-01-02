// What is going on with the reference videos right now, for the page: the
// one being read, the one Gemini watches, the dropped files being copied in,
// and why videos have to wait. Nothing here is saved.

import { create } from "zustand";
import type { WaitReason } from "@/studio/references/links/watch-video";

/** Why no link is watched now. `until` is null until the user does something. */
export interface LinksPause {
  reason: WaitReason;
  until: number | null;
}

interface ReadingState {
  /** The video being read, with how far it is (0 to 1). */
  reading: { referenceId: string; fraction: number } | null;
  /** Dropped files being copied in: reference id to how far (0 to 1). */
  copying: Record<string, number>;
  /** Videos wait because ffmpeg is not set up. */
  toolsMissing: boolean;
  /** The link Gemini is watching, by reference id. */
  watching: string | null;
  linksPaused: LinksPause | null;
  setCopying: (referenceId: string, fraction: number | null) => void;
}

export const useReadingStore = create<ReadingState>()((set) => ({
  reading: null,
  copying: {},
  toolsMissing: false,
  watching: null,
  linksPaused: null,
  setCopying: (referenceId, fraction) =>
    set(({ copying }) => {
      const { [referenceId]: _ended, ...others } = copying;
      return {
        copying:
          fraction === null ? others : { ...others, [referenceId]: fraction },
      };
    }),
}));
