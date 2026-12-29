import { Button } from "@repo/ui/button";
import { useIsMobile } from "@repo/ui/hooks/use-mobile";
import { BarChart2, Upload, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelOverviewHeader } from "@/components/explore/channel-overview-header";
import {
  ChannelSignedOut,
  ChannelSigningIn,
} from "@/components/explore/my-channel-states";
import {
  type CardVideo,
  OverlayButton,
  VideoCardFrame,
} from "@/components/explore/VideoCardFrame";
import { YoutubeProblemNotice } from "@/components/explore/youtube-problem-notice";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { SAMPLE_MY_CHANNEL_VIDEOS } from "@/lib/skeleton-samples";
import { click } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { SAMPLE_CHANNEL_OVERVIEW } from "@/lib/youtube-channel-samples";
import type {
  MyChannelOverview,
  MyChannelVideo,
} from "@/lib/youtube-my-channel-api";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";
import { ThumbnailUploadModal } from "./ThumbnailUploadModal";

interface MyChannelTabProps {
  onRemix: (thumbnailUrl: string, title: string) => void;
  onSelectVideo: (videoId: string) => void;
  onSettings: () => void;
}

/** As many columns of video cards as fit: one on a narrow window, more when wide. */
const VIDEO_GRID = "grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4";

const SAMPLE_VIEW = {
  channel: SAMPLE_CHANNEL_OVERVIEW,
  videos: SAMPLE_MY_CHANNEL_VIDEOS,
};

export function MyChannelTab({
  onRemix,
  onSelectVideo,
  onSettings,
}: MyChannelTabProps) {
  const isLoaded = useYtOAuthStore((s) => s.isLoaded);
  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const isConnecting = useYtOAuthStore((s) => s.isConnecting);
  const channelId = useYtOAuthStore((s) => s.channelId);

  const channel = useYtMyChannelStore((s) => s.channel);
  const videos = useYtMyChannelStore((s) => s.videos);
  const isLoading = useYtMyChannelStore((s) => s.isLoading);
  const isLoadingMore = useYtMyChannelStore((s) => s.isLoadingMore);
  const loadVideos = useYtMyChannelStore((s) => s.loadVideos);
  const loadMore = useYtMyChannelStore((s) => s.loadMore);
  const nextPageToken = useYtMyChannelStore((s) => s.nextPageToken);
  const error = useYtMyChannelStore((s) => s.error);
  const moreError = useYtMyChannelStore((s) => s.moreError);

  const [uploadTarget, setUploadTarget] = useState<MyChannelVideo | null>(null);

  // Load whenever a signed-in channel has nothing on screen: the first visit,
  // and again after a new sign-in empties the store (even into the same
  // channel). A failure stays on screen until the user retries.
  const needsLoad =
    isConnected && Boolean(channelId) && !channel && !isLoading && !error;
  useEffect(() => {
    if (needsLoad) {
      loadVideos();
    }
  }, [needsLoad, loadVideos]);

  if (isConnecting) {
    return <ChannelSigningIn />;
  }
  if (isLoaded && !isConnected) {
    return <ChannelSignedOut onSettings={onSettings} />;
  }
  if (error && !isLoading) {
    return (
      <YoutubeProblemNotice
        error={error}
        onRetry={loadVideos}
        onSettings={onSettings}
      />
    );
  }

  const view: { channel: MyChannelOverview; videos: MyChannelVideo[] } | null =
    channel && !isLoading ? { channel, videos } : null;

  return (
    <>
      <ScrollFadeEffect className="bs-under-header h-full overflow-x-hidden p-4 pt-2">
        <Skeleton data={view} label="Loading your channel" sample={SAMPLE_VIEW}>
          {(loaded) => (
            <>
              <ChannelOverviewHeader channel={loaded.channel} />
              {loaded.videos.length === 0 ? (
                <p className="py-12 text-center text-muted-foreground text-sm">
                  No videos on your channel yet. Upload one on YouTube and
                  refresh.
                </p>
              ) : (
                <div className={VIDEO_GRID}>
                  {loaded.videos.map((video) => (
                    <MyChannelVideoCard
                      key={video.id}
                      onAnalytics={() => onSelectVideo(video.id)}
                      onRemix={() => onRemix(video.thumbnailUrl, video.title)}
                      onUpload={() => setUploadTarget(video)}
                      video={video}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </Skeleton>

        {view && isLoadingMore && (
          <Skeleton className="mt-4" label="Loading more videos" loading>
            <div className={VIDEO_GRID}>
              {SAMPLE_MY_CHANNEL_VIDEOS.slice(0, 3).map((video) => (
                <MyChannelVideoCard key={video.id} video={video} />
              ))}
            </div>
          </Skeleton>
        )}

        {view && moreError && !isLoadingMore && (
          <div className="mt-4 flex justify-center">
            <Button
              onClick={() => {
                click();
                loadMore();
              }}
              size="sm"
              variant="outline"
            >
              Could not load more videos. Try again
            </Button>
          </div>
        )}

        {view && nextPageToken && !isLoadingMore && !moreError && (
          <LoadMoreSentinel onVisible={loadMore} />
        )}
      </ScrollFadeEffect>

      {uploadTarget && (
        <ThumbnailUploadModal
          onClose={() => setUploadTarget(null)}
          onSettings={onSettings}
          open
          videoId={uploadTarget.id}
          videoTitle={uploadTarget.title}
        />
      )}
    </>
  );
}

/** Loads the next page when scrolled into view; mounted only when one exists. */
function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = ref.current;
    if (!sentinel) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [onVisible]);
  return <div className="h-4" ref={ref} />;
}

interface MyChannelVideoCardProps {
  video: CardVideo & { id: string };
  /** Without handlers (a loading sample) the card has no buttons. */
  onUpload?: () => void;
  onRemix?: () => void;
  onAnalytics?: () => void;
}

function MyChannelVideoCard({
  video,
  onUpload,
  onRemix,
  onAnalytics,
}: MyChannelVideoCardProps) {
  // A phone has no hover: the buttons are always there, at touch size.
  const isMobile = useIsMobile();
  const iconButton = isMobile
    ? "flex size-12 items-center justify-center"
    : undefined;

  return (
    <VideoCardFrame
      overlay={(hovered) =>
        (hovered || isMobile) &&
        onUpload &&
        onAnalytics &&
        onRemix && (
          <>
            <div className="flex items-center gap-1">
              <OverlayButton
                className={iconButton}
                onClick={onUpload}
                title="Upload thumbnail"
              >
                <Upload className="size-3.5" />
              </OverlayButton>
              <OverlayButton
                className={iconButton}
                onClick={onAnalytics}
                title="Analytics"
              >
                <BarChart2 className="size-3.5" />
              </OverlayButton>
            </div>
            <OverlayButton
              className={cn(
                "flex items-center gap-1.5 bg-primary px-2.5 py-1.5 text-primary-foreground text-xs hover:bg-primary/90",
                isMobile && "min-h-12 px-4"
              )}
              onClick={onRemix}
              title="Remix"
            >
              <Wand2 className="size-3.5" />
              Remix
            </OverlayButton>
          </>
        )
      }
      video={video}
    />
  );
}
