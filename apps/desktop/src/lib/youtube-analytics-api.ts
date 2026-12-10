// YouTube Analytics API v2 reports for one video of the signed-in channel.
//
// Every report names the channel as `channel==MINE` (the channel the sign-in
// belongs to) and filters to the one video, with no `video` dimension: a
// `video` dimension makes it a "top videos" report, which Google refuses
// without `sort` and `maxResults`. Only metrics the API really has are asked
// for. Impressions and click-through rate are not among them (YouTube Studio
// shows those; the API does not), and asking for them is what made every
// analytics request fail before.

import {
  googleFetch,
  problemFromResponse,
  YoutubeApiError,
} from "@/lib/youtube-api-error";

const REPORTS_URL = "https://youtubeanalytics.googleapis.com/v2/reports";

/** One video's totals over a date range. */
export interface VideoStats {
  views: number;
  estimatedMinutesWatched: number;
  /** Seconds. */
  averageViewDuration: number;
  /** Percent of the video an average view watched, 0 to 100 (or more). */
  averageViewPercentage: number;
  likes: number;
  subscribersGained: number;
}

/** One day of a video's views. */
export interface DailyViews {
  /** YYYY-MM-DD. */
  day: string;
  views: number;
  estimatedMinutesWatched: number;
}

const STAT_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "likes",
  "subscribersGained",
] as const;

const DAILY_METRICS = ["views", "estimatedMinutesWatched"] as const;

interface ReportTable {
  columnHeaders?: { name?: string }[];
  rows?: unknown[][];
}

/** A report's column by name, so a reordered answer still reads right. */
function columnIndex(table: ReportTable, name: string): number {
  return (table.columnHeaders ?? []).findIndex(
    (header) => header.name === name
  );
}

const numberAt = (row: unknown[] | undefined, index: number): number => {
  const value = index >= 0 ? row?.[index] : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

async function report(
  accessToken: string,
  params: Record<string, string>
): Promise<ReportTable> {
  const url = new URL(REPORTS_URL);
  url.searchParams.set("ids", "channel==MINE");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await googleFetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw await problemFromResponse(response, "analytics");
  }
  const table = (await response.json().catch(() => null)) as ReportTable | null;
  if (!table) {
    throw new YoutubeApiError("other", { status: response.status });
  }
  return table;
}

/** One video's totals between two dates (YYYY-MM-DD, both included). */
export async function getVideoStats(
  accessToken: string,
  videoId: string,
  startDate: string,
  endDate: string
): Promise<VideoStats> {
  const table = await report(accessToken, {
    startDate,
    endDate,
    metrics: STAT_METRICS.join(","),
    filters: `video==${videoId}`,
  });
  // No row means no views in the range.
  const row = table.rows?.[0];
  const read = (metric: (typeof STAT_METRICS)[number]) =>
    numberAt(row, columnIndex(table, metric));
  return {
    views: read("views"),
    estimatedMinutesWatched: read("estimatedMinutesWatched"),
    averageViewDuration: read("averageViewDuration"),
    averageViewPercentage: read("averageViewPercentage"),
    likes: read("likes"),
    subscribersGained: read("subscribersGained"),
  };
}

/** One video's views per day between two dates, oldest first. */
export async function getVideoDailyViews(
  accessToken: string,
  videoId: string,
  startDate: string,
  endDate: string
): Promise<DailyViews[]> {
  const table = await report(accessToken, {
    startDate,
    endDate,
    metrics: DAILY_METRICS.join(","),
    dimensions: "day",
    filters: `video==${videoId}`,
    sort: "day",
  });
  const day = columnIndex(table, "day");
  const views = columnIndex(table, "views");
  const minutes = columnIndex(table, "estimatedMinutesWatched");
  return (table.rows ?? []).map((row) => ({
    day: String(row[day] ?? ""),
    views: numberAt(row, views),
    estimatedMinutesWatched: numberAt(row, minutes),
  }));
}
