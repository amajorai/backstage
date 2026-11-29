import { Button } from "@repo/ui/button";
import { Kbd } from "@repo/ui/kbd";
import { Loader2 } from "lucide-react";

interface CountdownViewProps {
  /** Seconds left; 0 while waiting for the first frame. */
  remaining: number;
  onCancel: () => void;
}

const RING_RADIUS = 54;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * The countdown before recording. ffmpeg is already running behind it (the
 * encoder warms up), and the part before zero is trimmed in the editor.
 */
export const CountdownView = ({ remaining, onCancel }: CountdownViewProps) => {
  const counting = remaining > 0;
  return (
    <div className="flex flex-col items-center gap-6 px-8 py-12">
      <div className="relative flex size-36 items-center justify-center">
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full -rotate-90"
          viewBox="0 0 120 120"
        >
          <circle
            className="stroke-muted"
            cx="60"
            cy="60"
            fill="none"
            r={RING_RADIUS}
            strokeWidth="6"
          />
          {counting ? (
            <circle
              className="stroke-red-500"
              cx="60"
              cy="60"
              fill="none"
              key={remaining}
              r={RING_RADIUS}
              strokeDasharray={RING_LENGTH}
              strokeLinecap="round"
              strokeWidth="6"
              style={{
                animation: "recorder-countdown-ring 1s linear forwards",
              }}
            />
          ) : null}
        </svg>
        <style>
          {`@keyframes recorder-countdown-ring { from { stroke-dashoffset: 0; } to { stroke-dashoffset: ${RING_LENGTH}; } }`}
        </style>
        {counting ? (
          <span
            aria-live="assertive"
            className="fade-in slide-in-from-bottom-1 animate-in font-black text-7xl tabular-nums tracking-tighter duration-200"
            key={remaining}
          >
            {remaining}
          </span>
        ) : (
          <Loader2
            aria-hidden="true"
            className="size-8 animate-spin text-muted-foreground"
          />
        )}
      </div>
      <div className="flex flex-col items-center gap-1 text-center">
        <p className="font-medium text-sm">
          {counting
            ? "Recording starts in a moment"
            : "Getting the recorder ready"}
        </p>
        <p className="text-muted-foreground text-xs">
          This dialog closes when recording starts. Stop from the recording bar.
        </p>
      </div>
      <Button onClick={onCancel} size="sm" variant="ghost">
        Cancel
        <Kbd>Esc</Kbd>
      </Button>
    </div>
  );
};
