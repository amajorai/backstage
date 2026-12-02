import { Button } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { Copy, Trash2 } from "lucide-react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import * as sounds from "@/lib/sounds";
import type { PageListProps } from "./types";

interface PageActionButtonProps {
  label: string;
  disabled?: boolean;
  onClick: (event: MouseEvent) => void;
  children: ReactNode;
}

function PageActionButton({
  label,
  disabled,
  onClick,
  children,
}: PageActionButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          className="h-5 w-5"
          disabled={disabled}
          onClick={onClick}
          size="icon-sm"
          variant="secondary"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

interface PageActionsProps
  extends Pick<PageListProps, "duplicatePage" | "removePage"> {
  index: number;
  pageCount: number;
  className: string;
  style?: CSSProperties;
  /** Keep the click from reaching a clickable page behind the buttons. */
  stopPropagation?: boolean;
}

/** Duplicate and delete buttons for one page; the last page cannot be deleted. */
export function PageActions({
  index,
  pageCount,
  duplicatePage,
  removePage,
  className,
  style,
  stopPropagation = false,
}: PageActionsProps) {
  const handler =
    (sound: () => void, action: (index: number) => void) =>
    (event: MouseEvent) => {
      if (stopPropagation) {
        event.stopPropagation();
      }
      sound();
      action(index);
    };

  return (
    <div className={className} style={style}>
      <PageActionButton
        label="Duplicate page"
        onClick={handler(sounds.click, duplicatePage)}
      >
        <Copy className="size-3" />
      </PageActionButton>
      <PageActionButton
        disabled={pageCount <= 1}
        label="Delete page"
        onClick={handler(sounds.delete_, removePage)}
      >
        <Trash2 className="size-3 text-destructive" />
      </PageActionButton>
    </div>
  );
}
