import { Check, Monitor } from "lucide-react";
import { useMemo } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { CaptureDisplay } from "@/studio/lib/native";
import { layoutDisplays } from "@/studio/recorder/recording-math";

interface DisplayMapProps {
  displays: readonly CaptureDisplay[];
  selectedId: string | null;
  onSelect: (displayId: string) => void;
  /** Height of the map area in CSS pixels. */
  height?: number;
  disabled?: boolean;
}

/** Gap between two touching displays, as a fraction of the box. */
const DISPLAY_INSET = 0.006;
/** Padding of the map panel (`p-5`). */
const MAP_PADDING_PX = 20;

/**
 * The displays drawn to scale in the arrangement the OS uses, each one a
 * button. The selected display is lit like a screen that is on.
 */
export const DisplayMap = ({
  displays,
  selectedId,
  onSelect,
  height = 208,
  disabled = false,
}: DisplayMapProps) => {
  const layout = useMemo(() => layoutDisplays(displays), [displays]);
  const byId = useMemo(
    () => new Map(displays.map((display) => [display.id, display])),
    [displays]
  );

  return (
    <div
      className="flex w-full items-center justify-center rounded-3xl bg-muted/40 p-5"
      style={{ height }}
    >
      <div
        className="relative"
        style={{
          aspectRatio: `${layout.aspect}`,
          // As wide as the panel allows without getting taller than it.
          width: `min(100%, ${Math.round((height - MAP_PADDING_PX * 2) * layout.aspect)}px)`,
        }}
      >
        {layout.items.map((item) => {
          const display = byId.get(item.id);
          if (!display) {
            return null;
          }
          const selected = item.id === selectedId;
          return (
            <button
              aria-label={`${display.name}, ${display.width} by ${display.height}${display.isPrimary ? ", main display" : ""}`}
              aria-pressed={selected}
              className={cn(
                "group absolute flex flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border text-center transition-all duration-150 disabled:pointer-events-none",
                selected
                  ? "border-primary bg-primary/15 ring-3 ring-primary/25"
                  : "border-border bg-background hover:border-foreground/30 hover:bg-muted"
              )}
              disabled={disabled}
              key={item.id}
              onClick={() => {
                if (!selected) {
                  sounds.click();
                  onSelect(item.id);
                }
              }}
              style={{
                left: `${(item.left + DISPLAY_INSET) * 100}%`,
                top: `${(item.top + DISPLAY_INSET * layout.aspect) * 100}%`,
                width: `${(item.width - DISPLAY_INSET * 2) * 100}%`,
                height: `${(item.height - DISPLAY_INSET * 2 * layout.aspect) * 100}%`,
              }}
              type="button"
            >
              {selected ? (
                <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check
                    aria-hidden="true"
                    className="size-2.5"
                    strokeWidth={3}
                  />
                </span>
              ) : null}
              <Monitor
                aria-hidden="true"
                className={cn(
                  "size-5 shrink-0",
                  selected
                    ? "font-medium text-foreground"
                    : "text-muted-foreground"
                )}
              />
              <span className="max-w-full truncate px-2 font-medium text-xs">
                {display.name}
              </span>
              <span className="max-w-full truncate px-2 text-[11px] text-muted-foreground tabular-nums">
                {display.width} x {display.height}
                {display.isPrimary ? " · Main" : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
