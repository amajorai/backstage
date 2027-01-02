// biome-ignore-all lint/style/useFilenamingConvention: the shared components are PascalCase files; renaming this one pulls its importers into the change
import type { ReactNode, RefObject } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  /** Item count badge after the label. */
  count?: number;
  /** The tab it opens, in a row that slides on phones (useTabSlide). */
  tab?: string;
  children: ReactNode;
}

/**
 * For a chip in a row that slides on phones: the mark carries the fill then,
 * and hands it back without a fade.
 */
export const CHIP_SLIDES =
  "group-data-sliding/chips:bg-transparent max-md:transition-none";

/**
 * The fill of the active chip while the content slides. Put it first in the
 * row, which is `group/chips relative`.
 */
export function ChipMark({
  className,
  mark,
}: {
  className?: string;
  mark: RefObject<HTMLElement | null>;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none invisible absolute rounded-md bg-primary group-data-sliding/chips:visible",
        className
      )}
      data-fit=""
      data-ink=""
      ref={mark}
    />
  );
}

/** A filter tab in a chip row (gallery folders, explore categories). */
export function FilterChip({
  active,
  onClick,
  count,
  tab,
  children,
}: FilterChipProps) {
  return (
    <button
      className={cn(
        "relative flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm transition-colors",
        tab !== undefined && CHIP_SLIDES,
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      )}
      data-tab={tab}
      onClick={() => {
        playClick();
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
