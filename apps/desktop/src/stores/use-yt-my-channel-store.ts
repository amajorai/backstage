import { create } from "zustand";
import { logger } from "@/lib/logger";
import type { MyChannelVideo } from "@/lib/youtube-my-channel-api";
import { getMyChannelVideos } from "@/lib/youtube-my-channel-api";
import { getValidAccessToken } from "@/lib/youtube-oauth";

interface YtMyChannelState {
  videos: MyChannelVideo[];
  isLoading: boolean;
  isLoadingMore: boolean;
  nextPageToken: string | undefined;
  error: string | null;
  loadVideos: () => Promise<void>;
  loadMore: () => Promise<void>;
  reset: () => void;
}

const EMPTY = {
  videos: [],
  isLoading: false,
  isLoadingMore: false,
  nextPageToken: undefined,
  error: null,
} satisfies Partial<YtMyChannelState>;

/**
 * Counts list starts (a first load or a reset). A page that arrives after the
 * list started over belongs to the old list and is dropped, so a slow page of
 * an earlier channel never lands in the new one.
 */
let generation = 0;

export const useYtMyChannelStore = create<YtMyChannelState>()((set, get) => ({
  ...EMPTY,

  loadVideos: async () => {
    const mine = ++generation;
    set({ isLoading: true, isLoadingMore: false, error: null });
    try {
      const token = await getValidAccessToken();
      if (mine !== generation) {
        return;
      }
      if (!token) {
        // No channel signed in: nothing of an earlier channel stays listed.
        set(EMPTY);
        return;
      }
      const { videos, nextPageToken } = await getMyChannelVideos(token);
      if (mine !== generation) {
        return;
      }
      set({ videos, nextPageToken, isLoading: false });
    } catch (error) {
      if (mine !== generation) {
        return;
      }
      logger.error(
        { err: error },
        "[YtMyChannelStore] Failed to load channel videos"
      );
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : "Failed to load videos",
      });
    }
  },

  loadMore: async () => {
    const { nextPageToken, isLoading, isLoadingMore } = get();
    if (!nextPageToken || isLoading || isLoadingMore) return;

    const mine = generation;
    set({ isLoadingMore: true });
    try {
      const token = await getValidAccessToken();
      if (mine !== generation) {
        return;
      }
      if (!token) {
        set({ isLoadingMore: false });
        return;
      }
      const { videos: newVideos, nextPageToken: newPageToken } =
        await getMyChannelVideos(token, nextPageToken);
      if (mine !== generation) {
        return;
      }
      set((state) => ({
        videos: [...state.videos, ...newVideos],
        nextPageToken: newPageToken,
        isLoadingMore: false,
      }));
    } catch (error) {
      if (mine !== generation) {
        return;
      }
      logger.error(
        { err: error },
        "[YtMyChannelStore] Failed to load more channel videos"
      );
      set({ isLoadingMore: false });
    }
  },

  reset: () => {
    generation++;
    set(EMPTY);
  },
}));
