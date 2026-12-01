import { Button } from "@repo/ui/button";
import type { ReactNode } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface ExportChoiceButtonProps {
  selected: boolean;
  onSelect: () => void;
  className?: string;
  children: ReactNode;
}

/**
 * One choice of a row in the Export dialog (format, size, upscale scale):
 * filled with the foreground colour when chosen, borderless otherwise.
 */
export function ExportChoiceButton({
  selected,
  onSelect,
  className,
  children,
}: ExportChoiceButtonProps) {
  return (
    <Button
      aria-pressed={selected}
      className={cn(
        className,
        selected
          ? "bg-foreground text-background hover:bg-foreground/90"
          : "border-0"
      )}
      onClick={() => {
        playClick();
        onSelect();
      }}
      size="sm"
      variant={selected ? "secondary" : "outline"}
    >
      {children}
    </Button>
  );
}
