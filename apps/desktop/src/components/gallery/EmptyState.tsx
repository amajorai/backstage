// biome-ignore-all lint/style/useFilenamingConvention: the gallery components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { Button } from "@repo/ui/button";
import type { ReactNode } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface EmptyStateAction {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
}

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  /** A small pill above the title, such as the page's "Experimental" mark. */
  badge?: ReactNode;
  /** A ghost button (with the click sound), or any node such as a menu. */
  action?: ReactNode | EmptyStateAction;
  /** Replaces the full-height layout, for example with a fixed height. */
  className?: string;
  descriptionClassName?: string;
}

function isButtonAction(action: unknown): action is EmptyStateAction {
  return typeof action === "object" && action !== null && "onClick" in action;
}

/** Empty state component for galleries and pages without content. */
export function EmptyState({
  icon,
  title,
  description,
  badge,
  action,
  className,
  descriptionClassName,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex h-full flex-col items-center justify-center gap-4",
        className
      )}
    >
      <div className="text-muted-foreground opacity-40">{icon}</div>
      {badge}
      <div className="text-center">
        <p className="font-medium">{title}</p>
        <p
          className={cn(
            "mt-1 text-muted-foreground text-sm",
            descriptionClassName
          )}
        >
          {description}
        </p>
      </div>
      {isButtonAction(action) ? (
        <Button
          onClick={() => {
            playClick();
            action.onClick();
          }}
          variant="ghost"
        >
          {action.icon}
          {action.label}
        </Button>
      ) : (
        action
      )}
    </div>
  );
}
