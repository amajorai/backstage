import { RotateCcw, Search, X } from "lucide-react";
import { type RefObject, useEffect } from "react";
import { ExploreVideoGrid } from "@/components/explore/explore-video-grid";
import {
  type CategoryId,
  useExploreFeed,
} from "@/components/explore/use-explore-feed";
import { EmptyState } from "@/components/gallery/EmptyState";
import { Skeleton } from "@/components/shared/loading-skeleton";
import type { GRID_COLUMNS } from "@/lib/grid-columns";
import { SAMPLE_VIDEOS } from "@/lib/skeleton-samples";
import type { YoutubeVideo } from "@/lib/youtube-api";
import { useYtFavouritesStore } from "@/stores/use-yt-favourites-store";

interface ExploreFeedProps {
  apiKey: string;
  category: CategoryId;
  /** How many videos the open feed has, once it loaded. */
  onCount: (count: number) => void;
  onRemix: (video: YoutubeVideo) => void;
  /** False while it stands beside the open feed. */
  open: boolean;
  query: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  viewMode: keyof typeof GRID_COLUMNS;
}

/** The videos of one Explore category or search. */
export function ExploreFeed({
  onCount,
  onRemix,
  viewMode,
  ...options
}: ExploreFeedProps) {
  const { open } = options;
  const feed = useExploreFeed(options);
  const favouriteIds = useYtFavouritesStore((s) => s.favouriteIds);
  const count = feed.videos.length;

  useEffect(() => {
    if (open && !feed.isLoading) {
      onCount(count);
    }
  }, [open, feed.isLoading, count, onCount]);

  if (!feed.isLoading && feed.error) {
    return (
      <EmptyState
        action={{
          icon: <RotateCcw className="size-4" />,
          label: "Retry",
          onClick: feed.retry,
        }}
        className="h-48"
        description={feed.error}
        descriptionClassName="max-w-sm"
        icon={<X className="size-10" />}
        title="Failed to load"
      />
    );
  }
  return (
    <Skeleton
      data={feed.isLoading ? null : feed.videos}
      label="Loading videos"
      sample={SAMPLE_VIDEOS}
    >
      {(videos) =>
        videos.length === 0 ? (
          <EmptyState
            className="h-48"
            description="Try a different search term"
            icon={<Search className="size-10" />}
            title="No results"
          />
        ) : (
          <>
            <ExploreVideoGrid
              isFavourite={(id) => favouriteIds.has(id)}
              onRemix={onRemix}
              videos={videos}
              viewMode={viewMode}
            />
            {feed.isLoadingMore && (
              <Skeleton className="mt-4" label="Loading more videos" loading>
                <ExploreVideoGrid
                  isFavourite={() => false}
                  onRemix={onRemix}
                  videos={SAMPLE_VIDEOS.slice(0, Number(viewMode) || 1)}
                  viewMode={viewMode}
                />
              </Skeleton>
            )}
          </>
        )
      }
    </Skeleton>
  );
}
