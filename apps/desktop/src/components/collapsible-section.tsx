// A section of a page that folds away: a header with a chevron, the name in
// plain case and a count, the section's own buttons on the right, and the
// content below. Whether it is open is remembered on this computer, per
// section, so a folded section stays folded after a restart.

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@repo/ui/collapsible";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

const STORAGE_PREFIX = "backstage:section-open:";

/** Whether the section saved under `id` is open; `fallback` when not saved. */
export function readSectionOpen(id: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_PREFIX + id);
    if (stored === "1") {
      return true;
    }
    if (stored === "0") {
      return false;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Saves the choice. A full or blocked storage only loses it for the next
 * start; the section still folds now.
 */
export function saveSectionOpen(id: string, open: boolean): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + id, open ? "1" : "0");
  } catch {
    // Not remembered, but still shown.
  }
}

interface CollapsibleSectionProps {
  /** Names the saved choice; one per section in the app. */
  id: string;
  title: string;
  /** How many things the section holds, shown beside the title. */
  count?: number;
  /** Buttons on the right of the header; they stay when the section folds. */
  actions?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}

export function CollapsibleSection({
  id,
  title,
  count,
  actions,
  defaultOpen = true,
  className,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(() => readSectionOpen(id, defaultOpen));

  return (
    <Collapsible
      className={cn("flex flex-col", className)}
      onOpenChange={(next) => {
        playClick();
        saveSectionOpen(id, next);
        setOpen(next);
      }}
      open={open}
      render={<section aria-label={title} />}
    >
      <header className="flex h-8 items-center gap-2">
        <CollapsibleTrigger className="group/section -ml-1.5 flex h-7 items-center gap-1.5 rounded-lg pr-2 pl-1 font-semibold text-foreground text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRight
            aria-hidden="true"
            className="size-4 text-muted-foreground transition-transform duration-200 group-data-[panel-open]/section:rotate-90 motion-reduce:transition-none"
          />
          {title}
          {count === undefined ? null : (
            <span className="font-normal text-muted-foreground tabular-nums">
              {count}
            </span>
          )}
        </CollapsibleTrigger>
        {actions ? (
          <div className="ml-auto flex items-center gap-1">{actions}</div>
        ) : null}
      </header>
      <CollapsibleContent className="h-[var(--collapsible-panel-height)] overflow-hidden transition-[height] duration-200 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
