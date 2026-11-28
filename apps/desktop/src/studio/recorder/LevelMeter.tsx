import { useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import { useAudioLevel } from "@/studio/recorder/use-audio-level";

interface LevelMeterProps {
  stream: MediaStream | null;
  /** "bar" is a wide horizontal meter, "bars" five small columns for the recording bar. */
  variant?: "bar" | "bars";
  className?: string;
}

const BAR_COUNT = 5;
const BAR_KEYS = Array.from(
  { length: BAR_COUNT },
  (_, index) => `bar-${index}`
);

/** Live microphone level. Updates its own DOM each frame (no re-render). */
export const LevelMeter = ({
  stream,
  variant = "bar",
  className,
}: LevelMeterProps) => {
  const fillRef = useRef<HTMLDivElement>(null);
  const barsRef = useRef<HTMLDivElement>(null);

  const onLevel = useCallback(
    (level: number) => {
      if (variant === "bar") {
        const fill = fillRef.current;
        if (fill) {
          fill.style.clipPath = `inset(0 ${Math.round((1 - level) * 1000) / 10}% 0 0)`;
        }
        return;
      }
      const bars = barsRef.current?.children;
      if (!bars) {
        return;
      }
      for (let index = 0; index < bars.length; index++) {
        const lit = level > index / BAR_COUNT + 0.02;
        (bars[index] as HTMLElement).dataset.lit = lit ? "true" : "false";
      }
    },
    [variant]
  );
  useAudioLevel(stream, onLevel);

  if (variant === "bars") {
    return (
      <div
        aria-hidden="true"
        className={cn("flex h-4 items-end gap-0.5", className)}
        ref={barsRef}
      >
        {BAR_KEYS.map((key, index) => (
          <span
            className="w-[3px] rounded-full bg-foreground/20 transition-colors duration-75 data-[lit=true]:bg-emerald-500"
            data-lit="false"
            key={key}
            style={{ height: `${40 + index * 15}%` }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative h-1.5 w-full overflow-hidden rounded-full bg-muted",
        className
      )}
    >
      <div
        className="absolute inset-0 rounded-full bg-linear-to-r from-emerald-500 via-emerald-400 to-amber-400"
        ref={fillRef}
        style={{ clipPath: "inset(0 100% 0 0)" }}
      />
    </div>
  );
};
