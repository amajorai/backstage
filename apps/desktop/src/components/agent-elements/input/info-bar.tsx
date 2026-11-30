import { IconX } from "@tabler/icons-react";
import { useState } from "react";
import { cn } from "../utils/cn";

/** Info strip attached above or below the input box. */
export type InfoBarConfig = {
  title?: string;
  description?: string;
  onClose?: () => void;
  position?: "top" | "bottom";
  /** Optional primary action rendered on the right (e.g. "Upgrade"). */
  action?: {
    label: string;
    onClick: () => void;
  };
};

/** An info bar renders only when it has a title or a description. */
export function hasInfoBar(config: InfoBarConfig | undefined): boolean {
  return Boolean(config && (config.title || config.description));
}

/** Info strip that collapses once its close button is pressed. */
export function InfoBar({ config }: { config: InfoBarConfig }) {
  const [isOpen, setIsOpen] = useState(true);
  const { title, description, action, onClose } = config;

  const close = () => {
    setIsOpen(false);
    onClose?.();
  };

  return (
    <div
      className={cn(
        "flex h-[34px] items-center justify-between gap-3 px-3",
        "overflow-hidden transition-all duration-150 ease-out",
        isOpen ? "max-h-[34px] opacity-100" : "max-h-0 opacity-0",
        config.position === "bottom"
          ? "rounded-b-an-input-border-radius"
          : "rounded-t-an-input-border-radius"
      )}
    >
      <div className="min-w-0 truncate text-an-foreground text-xs">
        {title && <span className="font-medium">{title}</span>}
        {description && (
          <span className="text-an-foreground-muted/80">
            {title ? ` ${description}` : description}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {action && (
          <button
            className="h-6 rounded-[4px] bg-an-primary-color px-2 font-medium text-an-send-button-color text-xs transition-[background-color,transform] duration-150 hover:bg-an-primary-color/90 active:scale-[0.98]"
            onClick={action.onClick}
            type="button"
          >
            {action.label}
          </button>
        )}
        {onClose && (
          <button
            aria-label="Close"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-an-foreground-muted/70 hover:bg-an-background-secondary hover:text-an-foreground"
            onClick={close}
            type="button"
          >
            <IconX className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        )}
      </div>
    </div>
  );
}
