import { Loader2, VideoOff } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface CameraBubbleProps {
  stream: MediaStream | null;
  pending?: boolean;
  className?: string;
}

/**
 * Live camera preview in the bubble shape the editor draws by default
 * (circle, mirrored), so what the user sees here is what the video gets.
 */
export const CameraBubble = ({
  stream,
  pending = false,
  className,
}: CameraBubbleProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    video.srcObject = stream;
    if (stream) {
      video.play().catch(() => undefined);
    }
    return () => {
      // Drop the reference only; the recorder store stops the tracks.
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <div
      className={cn(
        "relative aspect-square shrink-0 overflow-hidden rounded-full bg-muted shadow-lg ring-1 ring-foreground/10",
        className
      )}
    >
      <video
        aria-label="Camera preview"
        className={cn(
          "size-full -scale-x-100 object-cover transition-opacity duration-300",
          stream ? "opacity-100" : "opacity-0"
        )}
        muted
        playsInline
        ref={videoRef}
      />
      {stream ? null : (
        <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
          {pending ? (
            <Loader2 aria-hidden="true" className="size-5 animate-spin" />
          ) : (
            <VideoOff aria-hidden="true" className="size-5" />
          )}
        </div>
      )}
    </div>
  );
};
