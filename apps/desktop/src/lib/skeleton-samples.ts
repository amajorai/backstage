/**
 * Layout-only stand-ins for Skullet skeletons (see components/shared/loading-skeleton).
 *
 * Skullet renders these unseen to measure where each bar and block goes:
 * their text is drawn transparent and their images are hidden, so none of it
 * ever shows as content. Lengths roughly match real data so the skeleton
 * takes the same space the content will.
 */
import type { SvglLogo } from "@/lib/svgl";
import type { DailyMetrics, VideoAnalytics } from "@/lib/youtube-analytics-api";
import type { YoutubeVideo } from "@/lib/youtube-api";
import type { MyChannelVideo } from "@/lib/youtube-my-channel-api";

/** A 1x1 transparent GIF: sample images get a size from CSS, never a fetch. */
export const BLANK_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** `count` copies of `make(i)`, for a list or grid skeleton. */
export function sampleList<T>(count: number, make: (i: number) => T): T[] {
  return Array.from({ length: count }, (_, i) => make(i));
}

const TITLES = [
  "Layout sample title that runs across two lines of a card",
  "Shorter layout sample title",
  "Another layout sample title of a typical length here",
];

export function sampleVideo(i: number): YoutubeVideo {
  return {
    id: `skeleton-${i}`,
    title: TITLES[i % TITLES.length] ?? "",
    channelTitle: "Sample channel",
    thumbnailUrl: BLANK_IMAGE,
    viewCount: 120_000,
    likeCount: 4300,
    commentCount: 0,
    publishedAt: "2026-01-01T00:00:00Z",
    durationSeconds: 600,
  };
}

/** Two rows of the widest grid. */
export const SAMPLE_VIDEOS: YoutubeVideo[] = sampleList(10, sampleVideo);

/** Two rows of the three-column My Channel grid. */
export const SAMPLE_MY_CHANNEL_VIDEOS: MyChannelVideo[] = sampleList(
  6,
  (i) => ({
    id: `skeleton-${i}`,
    title: TITLES[i % TITLES.length] ?? "",
    description: "",
    thumbnailUrl: BLANK_IMAGE,
    publishedAt: "2026-01-01T00:00:00Z",
    viewCount: 120_000,
    likeCount: 4300,
    commentCount: 0,
    durationSeconds: 600,
  })
);

/** One video's stats panel: four stat cards, a 28-day chart, two uploads. */
export const SAMPLE_VIDEO_ANALYTICS: VideoAnalytics = {
  videoId: "skeleton",
  views: 120_000,
  estimatedMinutesWatched: 480_000,
  averageViewDuration: 245,
  impressions: 1_500_000,
  impressionsCtr: 0.064,
};

export const SAMPLE_DAILY_METRICS: DailyMetrics[] = sampleList(28, (i) => ({
  day: `2026-01-${String(i + 1).padStart(2, "0")}`,
  views: 4000,
  impressions: 50_000,
  impressionsCtr: 0.064,
}));

export const SAMPLE_THUMBNAIL_UPLOADS: {
  id: string;
  videoId: string;
  thumbnailUrl: string;
  projectId: string | null;
  note: string | null;
  uploadedAt: number;
}[] = sampleList(2, (i) => ({
  id: `skeleton-${i}`,
  videoId: "skeleton",
  thumbnailUrl: BLANK_IMAGE,
  projectId: null,
  note: "Layout sample note",
  uploadedAt: Date.UTC(2026, 0, 1),
}));

/** Enough logo tiles to fill the logo picker's grid. */
export const SAMPLE_LOGOS: SvglLogo[] = sampleList(48, (i) => ({
  id: -1 - i,
  title: "Sample logo",
  category: "",
  route: BLANK_IMAGE,
  url: "",
}));

/** Rows of the recorder's window list; four fill its panel. */
export const SAMPLE_WINDOWS: import("@/studio/lib/native").CaptureWindow[] =
  sampleList(4, (i) => ({
    id: `skeleton-${i}`,
    title: "Sample window title",
    appName: "Sample app",
    x: 0,
    y: 0,
    width: 1280,
    height: 800,
    displayId: "skeleton",
  }));
