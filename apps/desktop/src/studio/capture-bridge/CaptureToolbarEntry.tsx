// "Capture Toolbar" next to every Record entry point of the main window,
// labelled with its system-wide shortcut.

import { Button } from "@repo/ui/button";
import { DropdownMenuItem, DropdownMenuShortcut } from "@repo/ui/dropdown-menu";
import { ScreenShare } from "lucide-react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { toggleCaptureToolbar } from "@/studio/capture-bridge/capture-actions";
import { useCaptureShortcutLabel } from "@/studio/capture-bridge/capture-settings-store";

const LABEL = "Capture Toolbar";

/** A menu row that shows or hides the capture toolbar. */
export const CaptureToolbarMenuItem = ({
  iconClassName = "size-4",
  onSelect,
}: {
  iconClassName?: string;
  /** Runs first, for menus that close themselves. */
  onSelect?: () => void;
}) => {
  const shortcut = useCaptureShortcutLabel("toggleToolbar");
  return (
    <DropdownMenuItem
      onClick={() => {
        playClick();
        onSelect?.();
        toggleCaptureToolbar();
      }}
    >
      <ScreenShare className={cn("shrink-0", iconClassName)} />
      {LABEL}
      {shortcut ? (
        <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
      ) : null}
    </DropdownMenuItem>
  );
};

/** A small ghost button for button rows (the recordings shelf). */
export const CaptureToolbarButton = () => {
  const shortcut = useCaptureShortcutLabel("toggleToolbar");
  return (
    <Button
      onClick={() => {
        playClick();
        toggleCaptureToolbar();
      }}
      size="xs"
      title={shortcut ? `${LABEL} (${shortcut})` : LABEL}
      variant="ghost"
    >
      <ScreenShare />
      {LABEL}
      {shortcut ? (
        <span className="text-muted-foreground tabular-nums">{shortcut}</span>
      ) : null}
    </Button>
  );
};
