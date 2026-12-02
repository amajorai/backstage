import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  /** Item count badge after the label. */
  count?: number;
  children: ReactNode;
}

/** A filter tab in a chip row (gallery folders, explore categories). */
export function FilterChip({
  active,
  onClick,
  count,
  children,
}: FilterChipProps) {
  return (
    <button
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm transition-colors",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      )}
      onClick={() => {
        sounds.click();
        onClick();
      }}
      type="button"
    >
      {children}
      {count !== undefined && (
        <span
          className={cn(
            "rounded px-1 py-0.5 text-xs tabular-nums",
            active
              ? "bg-primary-foreground/20 text-primary-foreground"
              : "bg-muted text-muted-foreground"
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}
