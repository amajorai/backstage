// What is going on with the reference videos right now, for the page: the
// one being read, the dropped files being copied in, and whether the video
// tools are missing. Nothing here is saved.

import { create } from "zustand";

interface ReadingState {
  /** The video being read, with how far it is (0 to 1). */
  reading: { referenceId: string; fraction: number } | null;
  /** Dropped files being copied in: reference id to how far (0 to 1). */
  copying: Record<string, number>;
  /** Videos wait because ffmpeg is not set up. */
  toolsMissing: boolean;
  setCopying: (referenceId: string, fraction: number | null) => void;
}

export const useReadingStore = create<ReadingState>()((set) => ({
  reading: null,
  copying: {},
  toolsMissing: false,
  setCopying: (referenceId, fraction) =>
    set(({ copying }) => {
      const { [referenceId]: _ended, ...others } = copying;
      return {
        copying:
          fraction === null ? others : { ...others, [referenceId]: fraction },
      };
    }),
}));
