import { Button } from "@repo/ui/button";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Wand2 } from "lucide-react";
import { COLLECTION_DRAG_MIME } from "@/components/explore/CollectionTabRow";
import { SaveToFolderPopover } from "@/components/explore/SaveToFolderPopover";
import {
  OverlayButton,
  VideoCardFrame,
} from "@/components/explore/VideoCardFrame";
import * as sounds from "@/lib/sounds";
import type { YoutubeVideo } from "@/lib/youtube-api";

/**
 * An Explore video: save to folders, open on YouTube and remix on hover.
 * Saved videos keep the heart visible, and cards can be dragged onto a
 * saved-video folder tab.
 */
export function ExploreVideoCard({
  video,
  isFavourite,
  onRemix,
}: {
  video: YoutubeVideo;
  isFavourite: boolean;
  onRemix: (video: YoutubeVideo) => void;
}) {
  return (
    <VideoCardFrame
      onDragStart={(e) => {
        e.dataTransfer.setData(COLLECTION_DRAG_MIME, video.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      overlay={(hovered) =>
        (hovered || isFavourite) && (
          <>
            <div className="flex items-center gap-1">
              <SaveToFolderPopover isFavourite={isFavourite} video={video} />
              {hovered && (
                <OverlayButton
                  onClick={() => {
                    sounds.click();
                    openUrl(`https://www.youtube.com/watch?v=${video.id}`);
                  }}
                  title="Open in browser"
                >
                  <ExternalLink className="size-3.5" />
                </OverlayButton>
              )}
            </div>
            {hovered && (
              <Button
                className="gap-1.5 shadow-lg"
                onClick={() => {
                  sounds.click();
                  onRemix(video);
                }}
                size="sm"
              >
                <Wand2 className="size-3.5" />
                Remix
              </Button>
            )}
          </>
        )
      }
      video={video}
    />
  );
}
