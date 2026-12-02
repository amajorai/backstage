import { Eye, ThumbsUp } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/youtube-api";

/** What a video card shows of a YouTube video. */
export interface CardVideo {
  title: string;
  thumbnailUrl: string;
  viewCount: number;
  likeCount: number;
  /** Shown under the title when set. */
  channelTitle?: string;
}

interface VideoCardFrameProps {
  video: CardVideo;
  /** Buttons over the thumbnail (left and right end), given whether the card is hovered. */
  overlay: (hovered: boolean) => ReactNode;
  /** Makes the card draggable. */
  onDragStart?: (e: React.DragEvent) => void;
}

/** A YouTube video card: thumbnail with hover buttons, title, channel and counts. */
export function VideoCardFrame({
  video,
  overlay,
  onDragStart,
}: VideoCardFrameProps) {
  const [hovered, setHovered] = useState(false);
  const buttons = overlay(hovered);

  return (
    <div
      className="flex cursor-default flex-col gap-2 transition-transform hover:scale-[1.02]"
      draggable={onDragStart !== undefined}
      onDragStart={onDragStart}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-video overflow-hidden rounded-lg border border-border bg-muted">
        <img
          alt={video.title}
          className="h-full w-full object-cover"
          loading="lazy"
          src={video.thumbnailUrl}
        />
        {buttons && (
          <div className="absolute inset-0 flex items-end justify-between gap-1 p-2">
            {buttons}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <p
          className="line-clamp-2 font-medium text-xs leading-snug"
          title={video.title}
        >
          {video.title}
        </p>
        {video.channelTitle !== undefined && (
          <p className="truncate text-[10px] text-muted-foreground">
            {video.channelTitle}
          </p>
        )}
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
          <VideoCount icon={Eye} value={video.viewCount} />
          <VideoCount icon={ThumbsUp} value={video.likeCount} />
        </div>
      </div>
    </div>
  );
}

function VideoCount({
  icon: Icon,
  value,
}: {
  icon: typeof Eye;
  value: number;
}) {
  if (value <= 0) {
    return null;
  }
  return (
    <span className="flex items-center gap-1">
      <Icon className="size-3" />
      {formatCount(value)}
    </span>
  );
}

/**
 * The round translucent icon button drawn over a video thumbnail. Clicks do
 * not reach the card. `className` may replace the colors.
 */
export function OverlayButton({
  className,
  onClick,
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      className={cn(
        "rounded-full bg-black/40 p-1.5 text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-black/60",
        className
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
      type="button"
      {...props}
    />
  );
}
