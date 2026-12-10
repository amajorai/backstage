import { Button } from "@repo/ui/button";
import { Bot, Heart, RotateCcw, Search, Settings, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { CollectionTabRow } from "@/components/explore/CollectionTabRow";
import { ExploreVideoCard } from "@/components/explore/ExploreVideoCard";
import {
  CATEGORIES,
  SAVED_CATEGORY_ID,
  useExploreFeed,
} from "@/components/explore/use-explore-feed";
import { YoutubeAnalystPanel } from "@/components/explore/YoutubeAnalystPanel";
import { EmptyState } from "@/components/gallery/EmptyState";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { FilterChip } from "@/components/shared/FilterChip";
import { HistorySearchField } from "@/components/shared/HistorySearchField";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { PageLayout } from "@/components/shared/PageLayout";
import { PageNav } from "@/components/shared/PageNav";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { GRID_COLUMNS } from "@/lib/grid-columns";
import { RELEASE_FEATURES } from "@/lib/release-features";
import { SAMPLE_VIDEOS } from "@/lib/skeleton-samples";
import * as sounds from "@/lib/sounds";
import type { YoutubeVideo } from "@/lib/youtube-api";
import {
  ALL_SAVED_ID,
  useYtCollectionsStore,
} from "@/stores/use-yt-collections-store";
import { useYtFavouritesStore } from "@/stores/use-yt-favourites-store";

interface ExplorePageProps {
  onRemix: (thumbnailUrl: string, title: string) => void;
  onClose: () => void;
  onSettings: () => void;
}

export function ExplorePage({
  onRemix,
  onClose,
  onSettings,
}: ExplorePageProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const feed = useExploreFeed(scrollRef);
  const [searchInput, setSearchInput] = useState("");
  const [viewMode, setViewMode] = usePersistedViewMode(
    "view-mode:explore",
    "3"
  );
  const [analystOpen, setAnalystOpen] = useState(false);
  const [collectionId, setCollectionId] = useState<string>(ALL_SAVED_ID);

  const favouriteIds = useYtFavouritesStore((s) => s.favouriteIds);
  const favourites = useYtFavouritesStore((s) => s.favourites);
  const membership = useYtCollectionsStore((s) => s.membership);

  const visibleFavourites = useMemo(
    () =>
      collectionId === ALL_SAVED_ID
        ? favourites
        : favourites.filter((f) => membership.get(f.id)?.has(collectionId)),
    [favourites, membership, collectionId]
  );

  const showSaved = feed.category === SAVED_CATEGORY_ID;
  const remix = (video: YoutubeVideo) =>
    onRemix(video.thumbnailUrl, video.title);
  const grid = (
    videos: YoutubeVideo[],
    isFavourite: (id: string) => boolean
  ) => (
    <div className={`grid gap-4 ${GRID_COLUMNS[viewMode]}`}>
      {videos.map((video) => (
        <ExploreVideoCard
          isFavourite={isFavourite(video.id)}
          key={video.id}
          onRemix={remix}
          video={video}
        />
      ))}
    </div>
  );

  const renderFeed = () => {
    if (showSaved) {
      return visibleFavourites.length === 0 ? (
        <EmptyState
          className="h-48"
          description="Save videos to access them here"
          icon={<Heart className="size-10" />}
          title="No saved videos yet"
        />
      ) : (
        grid(visibleFavourites, () => true)
      );
    }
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
              {grid(videos, (id) => favouriteIds.has(id))}
              {feed.isLoadingMore && (
                <Skeleton className="mt-4" label="Loading more videos" loading>
                  {grid(
                    SAMPLE_VIDEOS.slice(0, Number(viewMode) || 1),
                    () => false
                  )}
                </Skeleton>
              )}
            </>
          )
        }
      </Skeleton>
    );
  };

  const toolbar = (
    <>
      <PageNav
        onBack={onClose}
        viewMode={{ value: viewMode, onChange: setViewMode }}
      />
      <div className="absolute left-1/2 -translate-x-1/2">
        <HistorySearchField
          count={feed.videos.length}
          history="explore"
          onChange={setSearchInput}
          onClear={() => {
            setSearchInput("");
            feed.clearSearch();
          }}
          onSubmit={(q) => {
            setSearchInput(q);
            feed.search(q);
          }}
          placeholder="Search YouTube"
          value={searchInput}
        />
      </div>
      {/* The analyst answers through an assistant agent, so it ships only
          with the assistant. */}
      {RELEASE_FEATURES.assistant && (
        <Button
          aria-label="AI Analyst"
          onClick={() => {
            sounds.click();
            setAnalystOpen(true);
          }}
          size="icon-sm"
          title="AI Analyst"
          variant="ghost"
        >
          <Bot className="size-4" />
        </Button>
      )}
    </>
  );

  if (!feed.apiKey) {
    return (
      <PageLayout toolbar={toolbar}>
        <EmptyState
          action={{
            icon: <Settings className="size-4" />,
            label: "Open Settings",
            onClick: onSettings,
          }}
          description="Add your YouTube Data API v3 key in Settings to explore trending thumbnails."
          icon={<Search className="size-10" />}
          title="YouTube API key required"
        />
      </PageLayout>
    );
  }

  return (
    <>
      <PageLayout toolbar={toolbar}>
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* The filters are the top of the scroll area, so the whole page
              slides under the floating header. */}
          <ScrollFadeEffect
            className="bs-under-header flex-1 p-4"
            onScroll={feed.loadMoreIfNearBottom}
            ref={scrollRef}
          >
            <div className="scrollbar-none -mx-4 -mt-4 flex shrink-0 items-center gap-1.5 overflow-x-auto px-5 py-3">
              {CATEGORIES.map((cat) => (
                <FilterChip
                  active={feed.category === cat.id && !feed.query}
                  key={String(cat.id)}
                  onClick={() => {
                    setSearchInput("");
                    feed.selectCategory(cat.id);
                  }}
                >
                  {cat.label}
                </FilterChip>
              ))}
            </div>
            {showSaved && (
              <CollectionTabRow
                onSelect={setCollectionId}
                selectedCollectionId={collectionId}
              />
            )}
            {renderFeed()}
          </ScrollFadeEffect>
        </div>
      </PageLayout>
      {RELEASE_FEATURES.assistant && (
        <YoutubeAnalystPanel
          onClose={() => setAnalystOpen(false)}
          open={analystOpen}
        />
      )}
    </>
  );
}
