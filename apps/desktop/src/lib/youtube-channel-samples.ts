// Layout-only stand-ins for the My Channel page's Skullet skeletons (see
// lib/skeleton-samples.ts for how samples are used). Never shown as content.

import { BLANK_IMAGE, sampleList } from "@/lib/skeleton-samples";
import type { DailyViews, VideoStats } from "@/lib/youtube-analytics-api";
import type { MyChannelOverview } from "@/lib/youtube-my-channel-api";
import type { ThumbnailHistoryEntry } from "@/lib/youtube-thumbnail-history";

export const SAMPLE_CHANNEL_OVERVIEW: MyChannelOverview = {
  id: "skeleton",
  title: "Sample channel name",
  handle: "@samplechannel",
  avatarUrl: BLANK_IMAGE,
  subscriberCount: 12_400,
  viewCount: 1_250_000,
  videoCount: 120,
  uploadsPlaylistId: "skeleton",
};

/** Six stat cards. */
export const SAMPLE_VIDEO_STATS: VideoStats = {
  views: 120_000,
  estimatedMinutesWatched: 480_000,
  averageViewDuration: 245,
  averageViewPercentage: 48.2,
  likes: 4300,
  subscribersGained: 210,
};

/** A 28-day chart. */
export const SAMPLE_DAILY_VIEWS: DailyViews[] = sampleList(28, (i) => ({
  day: `2026-01-${String(i + 1).padStart(2, "0")}`,
  views: 4000,
  estimatedMinutesWatched: 16_000,
}));

/** Two upload history rows. */
export const SAMPLE_THUMBNAIL_HISTORY: ThumbnailHistoryEntry[] = sampleList(
  2,
  (i) => ({
    id: `skeleton-${i}`,
    videoId: "skeleton",
    thumbnailUrl: BLANK_IMAGE,
    projectId: null,
    note: null,
    uploadedAt: Date.UTC(2026, 0, 1),
  })
);

/** A project tile row of the upload dialog. */
export const SAMPLE_PROJECT_TILES = sampleList(6, (i) => ({
  id: `skeleton-${i}`,
  name: "Sample project",
}));
