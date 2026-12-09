import { BarChart2, Tv2, Upload, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { sileo } from "sileo";
import {
  type CardVideo,
  OverlayButton,
  VideoCardFrame,
} from "@/components/explore/VideoCardFrame";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { SAMPLE_MY_CHANNEL_VIDEOS } from "@/lib/skeleton-samples";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";
import { ThumbnailUploadModal } from "./ThumbnailUploadModal";

interface MyChannelTabProps {
  onRemix: (thumbnailUrl: string, title: string) => void;
  onSelectVideo: (videoId: string) => void;
  onSettings?: () => void;
}

export function MyChannelTab({
  onRemix,
  onSelectVideo,
  onSettings,
}: MyChannelTabProps) {
  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const isConnecting = useYtOAuthStore((s) => s.isConnecting);
  const channelName = useYtOAuthStore((s) => s.channelName);

  const videos = useYtMyChannelStore((s) => s.videos);
  const isLoading = useYtMyChannelStore((s) => s.isLoading);
  const isLoadingMore = useYtMyChannelStore((s) => s.isLoadingMore);
  const loadVideos = useYtMyChannelStore((s) => s.loadVideos);
  const loadMore = useYtMyChannelStore((s) => s.loadMore);
  const nextPageToken = useYtMyChannelStore((s) => s.nextPageToken);
  const error = useYtMyChannelStore((s) => s.error);

  const [uploadTargetVideoId, setUploadTargetVideoId] = useState<string | null>(
    null
  );
  const [uploadTargetTitle, setUploadTargetTitle] = useState<string>("");

  const sentinelRef = useRef<HTMLDivElement>(null);
  const isConnectedRef = useRef(isConnected);

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  useEffect(() => {
    if (isConnected) {
      loadVideos();
    }
  }, [isConnected, loadVideos]);

  useEffect(() => {
    if (!sentinelRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && nextPageToken) {
          loadMore();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [loadMore, nextPageToken]);

  const handleUploadClick = useCallback(
    (videoId: string, videoTitle: string) => {
      setUploadTargetVideoId(videoId);
      setUploadTargetTitle(videoTitle);
    },
    []
  );

  const handleCloseUpload = useCallback(() => {
    setUploadTargetVideoId(null);
    setUploadTargetTitle("");
  }, []);

  if (!(isConnected || isConnecting)) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8">
        <div className="flex max-w-sm flex-col items-center gap-4 rounded-xl border border-border bg-muted/30 p-8 text-center">
          <div className="text-muted-foreground opacity-40">
            <Tv2 className="size-12" />
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="font-medium text-base">
              Connect Your YouTube Channel
            </p>
            <p className="text-muted-foreground text-sm">
              Link your account to view your videos, upload thumbnails, and
              analyze performance.
            </p>
          </div>
          <button
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground text-sm transition-colors hover:bg-primary/90"
            onClick={() => {
              if (onSettings) {
                onSettings();
              } else {
                sileo.info({
                  title:
                    "Open Settings → Discovery tab to connect your channel",
                });
              }
            }}
            type="button"
          >
            Go to Settings
          </button>
        </div>
      </div>
    );
  }

  if (!isLoading && error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <div className="text-muted-foreground opacity-40">
          <X className="size-10" />
        </div>
        <div className="text-center">
          <p className="font-medium">Failed to load videos</p>
          <p className="mt-1 max-w-sm text-muted-foreground text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (!isLoading && videos.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
        <p className="font-medium text-muted-foreground">
          No videos found on your channel.
        </p>
        {channelName && (
          <p className="text-muted-foreground text-sm">{channelName}</p>
        )}
      </div>
    );
  }

  return (
    <>
      <ScrollFadeEffect className="bs-under-header h-full p-4 pt-2">
        <Skeleton
          data={isLoading ? null : videos}
          label="Loading your videos"
          sample={SAMPLE_MY_CHANNEL_VIDEOS}
        >
          {(items) => (
            <>
              {channelName && (
                <p className="mb-3 text-muted-foreground text-sm">
                  {channelName} · {items.length} video
                  {items.length !== 1 && "s"}
                </p>
              )}
              <div className="grid grid-cols-3 gap-4">
                {items.map((video) => (
                  <MyChannelVideoCard
                    key={video.id}
                    onAnalytics={() => onSelectVideo(video.id)}
                    onRemix={() => onRemix(video.thumbnailUrl, video.title)}
                    onUpload={() => handleUploadClick(video.id, video.title)}
                    video={video}
                  />
                ))}
              </div>
            </>
          )}
        </Skeleton>

        {!isLoading && isLoadingMore && (
          <Skeleton className="mt-4" label="Loading more videos" loading>
            <div className="grid grid-cols-3 gap-4">
              {SAMPLE_MY_CHANNEL_VIDEOS.slice(0, 3).map((video) => (
                <MyChannelVideoCard
                  key={video.id}
                  onAnalytics={() => undefined}
                  onRemix={() => undefined}
                  onUpload={() => undefined}
                  video={video}
                />
              ))}
            </div>
          </Skeleton>
        )}

        {!isLoading && nextPageToken && !isLoadingMore && (
          <div className="h-4" ref={sentinelRef} />
        )}
      </ScrollFadeEffect>

      {uploadTargetVideoId && (
        <ThumbnailUploadModal
          onClose={handleCloseUpload}
          open={!!uploadTargetVideoId}
          videoId={uploadTargetVideoId}
          videoTitle={uploadTargetTitle}
        />
      )}
    </>
  );
}

interface MyChannelVideoCardProps {
  video: CardVideo & { id: string };
  onUpload: () => void;
  onRemix: () => void;
  onAnalytics: () => void;
}

function MyChannelVideoCard({
  video,
  onUpload,
  onRemix,
  onAnalytics,
}: MyChannelVideoCardProps) {
  return (
    <VideoCardFrame
      overlay={(hovered) =>
        hovered && (
          <>
            <div className="flex items-center gap-1">
              <OverlayButton onClick={onUpload} title="Upload Thumbnail">
                <Upload className="size-3.5" />
              </OverlayButton>
              <OverlayButton onClick={onAnalytics} title="Analytics">
                <BarChart2 className="size-3.5" />
              </OverlayButton>
            </div>
            <OverlayButton
              className="flex items-center gap-1.5 bg-primary px-2.5 py-1.5 text-primary-foreground text-xs hover:bg-primary/90"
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
