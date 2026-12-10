import { create } from "zustand";
import { logger } from "@/lib/logger";
import { YoutubeApiError } from "@/lib/youtube-api-error";
import {
  getMyChannel,
  getMyChannelVideos,
  type MyChannelOverview,
  type MyChannelVideo,
} from "@/lib/youtube-my-channel-api";
import { withAccessToken } from "@/lib/youtube-oauth";

// The signed-in channel's overview and its uploads, page by page. A failure
// is kept as a `YoutubeApiError`, which the page turns into plain words and
// an action (lib/youtube-api-error.ts).

interface YtMyChannelState {
  channel: MyChannelOverview | null;
  videos: MyChannelVideo[];
  isLoading: boolean;
  isLoadingMore: boolean;
  nextPageToken: string | undefined;
  /** Why the channel did not load. */
  error: YoutubeApiError | null;
  /** Why the next page did not load (the list above stays). */
  moreError: YoutubeApiError | null;
  loadVideos: () => Promise<void>;
  loadMore: () => Promise<void>;
  reset: () => void;
}

const EMPTY = {
  channel: null,
  videos: [],
  isLoading: false,
  isLoadingMore: false,
  nextPageToken: undefined,
  error: null,
  moreError: null,
} satisfies Partial<YtMyChannelState>;

const asProblem = (error: unknown): YoutubeApiError =>
  error instanceof YoutubeApiError ? error : new YoutubeApiError("other");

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
    set({
      isLoading: true,
      isLoadingMore: false,
      error: null,
      moreError: null,
    });
    try {
      const { channel, page } = await withAccessToken(async (token) => {
        const overview = await getMyChannel(token);
        const first = overview.uploadsPlaylistId
          ? await getMyChannelVideos(token, overview.uploadsPlaylistId)
          : { videos: [] };
        return { channel: overview, page: first };
      });
      if (mine !== generation) {
        return;
      }
      set({
        channel,
        videos: page.videos,
        nextPageToken: page.nextPageToken,
        isLoading: false,
      });
    } catch (error) {
      if (mine !== generation) {
        return;
      }
      const problem = asProblem(error);
      logger.error(
        { problem: problem.problem, reason: problem.reason },
        "[YtMyChannelStore] Channel did not load"
      );
      set({ ...EMPTY, error: problem });
    }
  },

  loadMore: async () => {
    const { channel, nextPageToken, isLoading, isLoadingMore } = get();
    const playlist = channel?.uploadsPlaylistId;
    if (!(nextPageToken && playlist) || isLoading || isLoadingMore) {
      return;
    }

    const mine = generation;
    set({ isLoadingMore: true, moreError: null });
    try {
      const page = await withAccessToken((token) =>
        getMyChannelVideos(token, playlist, nextPageToken)
      );
      if (mine !== generation) {
        return;
      }
      set((state) => ({
        videos: [...state.videos, ...page.videos],
        nextPageToken: page.nextPageToken,
        isLoadingMore: false,
      }));
    } catch (error) {
      if (mine !== generation) {
        return;
      }
      const problem = asProblem(error);
      logger.error(
        { problem: problem.problem, reason: problem.reason },
        "[YtMyChannelStore] Next page did not load"
      );
      set({ isLoadingMore: false, moreError: problem });
    }
  },

  reset: () => {
    generation++;
    set(EMPTY);
  },
}));
