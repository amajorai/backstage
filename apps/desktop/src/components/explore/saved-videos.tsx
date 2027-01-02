import { useTabSlide } from "@repo/ui/hooks/use-tab-slide";
import { Heart } from "lucide-react";
import { useMemo } from "react";
import { CollectionTabRow } from "@/components/explore/CollectionTabRow";
import { ExploreVideoGrid } from "@/components/explore/explore-video-grid";
import { EmptyState } from "@/components/gallery/EmptyState";
import type { GRID_COLUMNS } from "@/lib/grid-columns";
import { cn } from "@/lib/utils";
import type { YoutubeVideo } from "@/lib/youtube-api";
import {
  ALL_SAVED_ID,
  useYtCollectionsStore,
} from "@/stores/use-yt-collections-store";
import { useYtFavouritesStore } from "@/stores/use-yt-favourites-store";

interface SavedVideosProps {
  collectionId: string;
  onCollection: (id: string) => void;
  onRemix: (video: YoutubeVideo) => void;
  viewMode: keyof typeof GRID_COLUMNS;
}

/** The saved videos, with a tab for each collection of them. */
export function SavedVideos({
  collectionId,
  onCollection,
  onRemix,
  viewMode,
}: SavedVideosProps) {
  const favourites = useYtFavouritesStore((s) => s.favourites);
  const collections = useYtCollectionsStore((s) => s.collections);
  const membership = useYtCollectionsStore((s) => s.membership);
  const tabs = useMemo(
    () => [ALL_SAVED_ID, ...collections.map((each) => each.id)],
    [collections]
  );
  const slides = collections.length > 0;
  const slide = useTabSlide({
    drag: slides,
    onTab: onCollection,
    tab: collectionId,
    tabs,
  });

  return (
    <>
      <CollectionTabRow
        mark={slide.mark}
        onOpen={onCollection}
        onSelect={slide.to}
        selectedCollectionId={collectionId}
      />
      {/* Without collections a finger here moves the categories. */}
      <div
        className={cn(
          "max-md:-mx-4 max-md:scroll-mt-[calc(var(--bs-header-height,0px)+5.75rem)] max-md:px-4",
          slides && "max-md:touch-pan-y max-md:touch-pinch-zoom"
        )}
        ref={slide.frame}
      >
        {/* A finger below a short page slides it too. */}
        <div className="max-md:min-h-[60dvh]">
          {slide.panes.map((id) => (
            <div data-pane={id} key={id}>
              <SavedGrid
                onRemix={onRemix}
                videos={
                  id === ALL_SAVED_ID
                    ? favourites
                    : favourites.filter((f) => membership.get(f.id)?.has(id))
                }
                viewMode={viewMode}
              />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function SavedGrid({
  onRemix,
  videos,
  viewMode,
}: {
  onRemix: (video: YoutubeVideo) => void;
  videos: YoutubeVideo[];
  viewMode: keyof typeof GRID_COLUMNS;
}) {
  return videos.length === 0 ? (
    <EmptyState
      className="h-48"
      description="Save videos to access them here"
      icon={<Heart className="size-10" />}
      title="No saved videos yet"
    />
  ) : (
    <ExploreVideoGrid
      isFavourite={() => true}
      onRemix={onRemix}
      videos={videos}
      viewMode={viewMode}
    />
  );
}
