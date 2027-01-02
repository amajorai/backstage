import { ExploreVideoCard } from "@/components/explore/ExploreVideoCard";
import { GRID_COLUMNS } from "@/lib/grid-columns";
import type { YoutubeVideo } from "@/lib/youtube-api";

interface ExploreVideoGridProps {
  isFavourite: (id: string) => boolean;
  onRemix: (video: YoutubeVideo) => void;
  videos: YoutubeVideo[];
  viewMode: keyof typeof GRID_COLUMNS;
}

/** The video cards of an Explore feed or of the saved videos. */
export function ExploreVideoGrid({
  isFavourite,
  onRemix,
  videos,
  viewMode,
}: ExploreVideoGridProps) {
  return (
    <div className={`grid gap-4 ${GRID_COLUMNS[viewMode]}`}>
      {videos.map((video) => (
        <ExploreVideoCard
          isFavourite={isFavourite(video.id)}
          key={video.id}
          onRemix={onRemix}
          video={video}
        />
      ))}
    </div>
  );
}
