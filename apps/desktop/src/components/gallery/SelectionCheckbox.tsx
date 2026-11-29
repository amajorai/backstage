import { Check, Circle } from "lucide-react";
import { cn } from "@/lib/utils";

interface SelectionCheckboxProps {
  /** Whether the item is currently selected */
  isSelected: boolean;
  /** Whether selection mode is active */
  isSelectionMode: boolean;
  /** Optional class name for the container */
  className?: string;
}

/**
 * Selection checkbox overlay for gallery/trash items.
 * Shows a check icon when selected, or an empty circle when in selection mode but not selected.
 */
export function SelectionCheckbox({
  isSelected,
  isSelectionMode,
  className,
}: SelectionCheckboxProps) {
  // Only show when in selection mode or when selected
  if (!(isSelectionMode || isSelected)) {
    return null;
  }

  return (
    <div className={cn("absolute top-2 left-2 z-20", className)}>
      {/* Both states carry a white ring plus a dark hairline, so they read on
          white screenshots and on dark artwork alike. The old white-on-white
          tick disappeared on light images. */}
      {isSelected ? (
        <div className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_0_0_2px_white,0_0_0_3px_rgb(0_0_0/0.25),0_2px_6px_rgb(0_0_0/0.3)]">
          <Check className="size-4" strokeWidth={3} />
        </div>
      ) : (
        <div className="flex size-6 items-center justify-center rounded-full border-2 border-white bg-black/35 shadow-[0_0_0_1px_rgb(0_0_0/0.3),0_2px_6px_rgb(0_0_0/0.25)]">
          <Circle className="size-4 text-transparent" />
        </div>
      )}
    </div>
  );
}
