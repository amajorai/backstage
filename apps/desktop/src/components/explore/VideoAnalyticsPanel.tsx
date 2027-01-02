import {
  Credenza,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { useTabSlide } from "@repo/ui/hooks/use-tab-slide";
import { format, parseISO, subDays } from "date-fns";
import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { YoutubeProblemNotice } from "@/components/explore/youtube-problem-notice";
import { ChipMark } from "@/components/shared/FilterChip";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { useTimeZone } from "@/hooks/use-time-zone";
import { logger } from "@/lib/logger";
import { click } from "@/lib/sounds";
import { formatInTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";
import {
  type DailyViews,
  getVideoDailyViews,
  getVideoStats,
  type VideoStats,
} from "@/lib/youtube-analytics-api";
import { formatCount } from "@/lib/youtube-api";
import {
  SAMPLE_DAILY_VIEWS,
  SAMPLE_THUMBNAIL_HISTORY,
  SAMPLE_VIDEO_STATS,
} from "@/lib/youtube-channel-samples";
import { withAccessToken } from "@/lib/youtube-oauth";
import {
  listThumbnailHistory,
  type ThumbnailHistoryEntry,
} from "@/lib/youtube-thumbnail-history";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";

interface VideoAnalyticsPanelProps {
  videoId: string | null;
  onClose: () => void;
  onSettings: () => void;
}

interface AnalyticsViewData {
  stats: VideoStats;
  daily: DailyViews[];
  /** Null when the local upload history could not be read. */
  history: ThumbnailHistoryEntry[] | null;
}

const SAMPLE_ANALYTICS_VIEW: AnalyticsViewData = {
  stats: SAMPLE_VIDEO_STATS,
  daily: SAMPLE_DAILY_VIEWS,
  history: SAMPLE_THUMBNAIL_HISTORY,
};

type DateRange = "7d" | "28d" | "90d";

const DATE_RANGE_OPTIONS: { value: DateRange; label: string; days: number }[] =
  [
    { value: "7d", label: "7 days", days: 7 },
    { value: "28d", label: "28 days", days: 28 },
    { value: "90d", label: "90 days", days: 90 },
  ];
const DATE_RANGES = DATE_RANGE_OPTIONS.map((option) => option.value);

const CHART_PRIMARY = "var(--primary)";
const CHART_MUTED = "var(--muted-foreground)";

/** "4m 05s" for a view duration in seconds. */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

/** "Dec 1, 2026, 09:05" */
const UPLOADED_AT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

/** "8.1K h" style watch time from minutes. */
function formatWatchTime(minutes: number): string {
  const hours = minutes / 60;
  return hours < 10
    ? `${hours.toFixed(1)} h`
    : `${formatCount(Math.round(hours))} h`;
}

function dayLabel(day: string, pattern: string): string {
  const date = parseISO(day);
  return Number.isNaN(date.getTime()) ? day : format(date, pattern);
}

async function loadHistory(
  videoId: string
): Promise<ThumbnailHistoryEntry[] | null> {
  try {
    return await listThumbnailHistory(videoId);
  } catch {
    logger.warn("[YtAnalytics] The thumbnail history could not be read");
    return null;
  }
}

export function VideoAnalyticsPanel({
  videoId,
  onClose,
  onSettings,
}: VideoAnalyticsPanelProps) {
  const [dateRange, setDateRange] = useState<DateRange>("28d");
  // The sheet keeps its numbers while it closes.
  const [shownId, setShownId] = useState(videoId);
  if (videoId && videoId !== shownId) {
    setShownId(videoId);
  }
  const title = useYtMyChannelStore(
    (s) => s.videos.find((video) => video.id === videoId)?.title ?? null
  );
  const slide = useTabSlide({
    onTab: setDateRange,
    tab: dateRange,
    tabs: DATE_RANGES,
  });

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={videoId !== null}
      variant="sheet"
    >
      <CredenzaContent className="overflow-x-hidden">
        <CredenzaHeader className="flex flex-row items-start justify-between gap-3 border-border border-b in-drawer:py-2 pb-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <div className="min-w-0">
            <CredenzaTitle>Analytics</CredenzaTitle>
            <CredenzaDescription className="mt-0.5 line-clamp-2 break-words">
              {title ?? "How this video did on YouTube"}
            </CredenzaDescription>
          </div>
          <CredenzaClose asChild>
            <button
              aria-label="Close analytics"
              className="in-drawer:flex in-drawer:size-12 shrink-0 in-drawer:items-center in-drawer:justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => click()}
              type="button"
            >
              <X className="size-4" />
            </button>
          </CredenzaClose>
        </CredenzaHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overflow-x-hidden p-4 in-drawer:[&_button]:min-h-12">
          <div className="group/chips relative flex flex-wrap gap-2">
            <ChipMark className="rounded-full" mark={slide.mark} />
            {DATE_RANGE_OPTIONS.map((opt) => (
              <button
                aria-pressed={dateRange === opt.value}
                className={cn(
                  "rounded-full px-3.5 py-1.5 font-medium text-sm transition-colors group-data-sliding/chips:bg-muted max-md:transition-none",
                  dateRange === opt.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                )}
                data-tab={opt.value}
                key={opt.value}
                onClick={() => {
                  click();
                  slide.to(opt.value);
                }}
                type="button"
              >
                {/* Over the mark, which is over the fill of each chip. */}
                <span className="relative">{opt.label}</span>
              </button>
            ))}
          </div>

          {shownId && (
            <div
              className="in-drawer:-mx-4 shrink-0 in-drawer:touch-pan-y in-drawer:scroll-mt-24 in-drawer:px-4"
              ref={slide.frame}
            >
              <div>
                {slide.panes.map((range) => (
                  <div data-pane={range} key={`${shownId} ${range}`}>
                    <RangeAnalytics
                      onSettings={onSettings}
                      range={range}
                      videoId={shownId}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </CredenzaContent>
    </Credenza>
  );
}

/** How a video did over one period; it loads once it is on the page. */
function RangeAnalytics({
  onSettings,
  range,
  videoId,
}: {
  onSettings: () => void;
  range: DateRange;
  videoId: string;
}) {
  const [view, setView] = useState<AnalyticsViewData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  // Retry loads again
  useEffect(() => {
    let cancelled = false;
    setView(null);
    setError(null);

    const days = DATE_RANGE_OPTIONS.find((o) => o.value === range)?.days ?? 28;
    const today = new Date();
    const endDate = format(today, "yyyy-MM-dd");
    // Both ends count, so "7 days" is today and the six days before it.
    const startDate = format(subDays(today, days - 1), "yyyy-MM-dd");

    const load = async () => {
      try {
        const [[stats, daily], history] = await Promise.all([
          withAccessToken((token) =>
            Promise.all([
              getVideoStats(token, videoId, startDate, endDate),
              getVideoDailyViews(token, videoId, startDate, endDate),
            ])
          ),
          loadHistory(videoId),
        ]);
        if (!cancelled) {
          setView({ stats, daily, history });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [videoId, range, attempt]);

  return error ? (
    <YoutubeProblemNotice
      compact
      error={error}
      onRetry={() => setAttempt((n) => n + 1)}
      onSettings={onSettings}
    />
  ) : (
    <Skeleton
      data={view}
      label="Loading analytics"
      sample={SAMPLE_ANALYTICS_VIEW}
    >
      {(loaded) => <AnalyticsView {...loaded} />}
    </Skeleton>
  );
}

function AnalyticsView({ stats, daily, history }: AnalyticsViewData) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Views" value={formatCount(stats.views)} />
        <StatCard
          label="Watch time"
          value={formatWatchTime(stats.estimatedMinutesWatched)}
        />
        <StatCard
          label="Average view"
          value={formatDuration(stats.averageViewDuration)}
        />
        <StatCard
          label="Watched on average"
          value={`${stats.averageViewPercentage.toFixed(1)}%`}
        />
        <StatCard label="Likes" value={formatCount(stats.likes)} />
        <StatCard
          label="Subscribers gained"
          value={formatCount(stats.subscribersGained)}
        />
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="font-medium text-foreground text-sm">Daily views</h3>
        {daily.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No views in this period yet. YouTube adds a day&apos;s numbers two
            or three days later.
          </p>
        ) : (
          <DailyViewsChart daily={daily} />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-medium text-foreground text-sm">
          Thumbnail history
        </h3>
        <ThumbnailHistory history={history} />
      </section>
    </div>
  );
}

function DailyViewsChart({ daily }: { daily: DailyViews[] }) {
  // Two periods are on the page while they slide.
  const shade = useId();
  return (
    <div className="min-w-0 rounded-xl border border-border bg-muted/30 p-4">
      <ResponsiveContainer height={160} width="100%">
        <AreaChart
          data={daily}
          margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
        >
          <defs>
            <linearGradient id={shade} x1="0" x2="0" y1="0" y2="1">
              <stop offset="5%" stopColor={CHART_PRIMARY} stopOpacity={0.3} />
              <stop offset="95%" stopColor={CHART_PRIMARY} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            axisLine={false}
            dataKey="day"
            interval="preserveStartEnd"
            tick={{ fontSize: 10, fill: CHART_MUTED }}
            tickFormatter={(day: string) => dayLabel(day, "MMM d")}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: CHART_MUTED }}
            tickFormatter={(v: number) => formatCount(v)}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "var(--popover)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              fontSize: "12px",
              color: "var(--foreground)",
            }}
            labelFormatter={(day) => dayLabel(String(day), "MMM d, yyyy")}
          />
          <Area
            dataKey="views"
            fill={`url(#${shade})`}
            name="Views"
            stroke={CHART_PRIMARY}
            strokeWidth={2}
            type="monotone"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ThumbnailHistory({
  history,
}: {
  history: ThumbnailHistoryEntry[] | null;
}) {
  const timeZone = useTimeZone();
  if (history === null) {
    return (
      <p className="text-muted-foreground text-sm">
        The upload history could not be read. The numbers above are not
        affected.
      </p>
    );
  }
  if (history.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Thumbnails you upload from Backstage show up here.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {history.map((entry) => (
        <li
          className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 p-3"
          key={entry.id}
        >
          {entry.thumbnailUrl ? (
            <img
              alt=""
              className="aspect-video w-24 shrink-0 rounded-md object-cover"
              referrerPolicy="no-referrer"
              src={entry.thumbnailUrl}
            />
          ) : (
            <div className="aspect-video w-24 shrink-0 rounded-md bg-muted" />
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-foreground text-xs">
              {formatInTimeZone(
                entry.uploadedAt,
                timeZone,
                UPLOADED_AT,
                "en-US"
              )}
            </span>
            <span className="text-muted-foreground text-xs">
              {entry.projectId ? "From a project" : "From a file"}
            </span>
            {entry.note && (
              <span className="line-clamp-2 break-words text-foreground text-xs">
                {entry.note}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-muted/30 p-4">
      <span className="truncate text-muted-foreground text-xs">{label}</span>
      <span className="truncate font-semibold text-foreground text-lg">
        {value}
      </span>
    </div>
  );
}
