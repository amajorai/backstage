import { Button } from "@repo/ui/button";
import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface ToggleButtonProps {
  active: boolean;
  onClick: () => void;
  className: string;
  /** Look when off; on is always "secondary". */
  offVariant?: "ghost" | "outline";
  title?: string;
  children: ReactNode;
}

/** A button that shows an on or off state and clicks with a sound. */
export function ToggleButton({
  active,
  onClick,
  className,
  offVariant = "ghost",
  title,
  children,
}: ToggleButtonProps) {
  return (
    <Button
      className={className}
      onClick={() => {
        sounds.click();
        onClick();
      }}
      title={title}
      variant={active ? "secondary" : offVariant}
    >
      {children}
    </Button>
  );
}

interface PillToggleProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** A bordered pill that fills with the primary color when on. */
export function PillToggle({ active, onClick, children }: PillToggleProps) {
  return (
    <button
      className={cn(
        "flex-1 rounded-md border px-2 py-1 text-xs transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-transparent text-muted-foreground hover:border-muted-foreground"
      )}
      onClick={() => {
        sounds.click();
        onClick();
      }}
      type="button"
    >
      {children}
    </button>
  );
}
