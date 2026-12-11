import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import type { CSSProperties } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  ariaKeyShortcuts,
  isMacPlatform,
  recorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";
import { showsRecordingBar } from "@/studio/recorder/recorder-phase";
import { useRecorder } from "@/studio/stores/recorder-store";
import { openRecorder } from "@/studio/stores/studio-ui-store";

const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;

interface RecordButtonProps {
  className?: string;
}

/**
 * The red Record button of the title bar, on every screen. While a
 * recording runs it shows that instead (the recording bar has the controls).
 */
export const RecordButton = ({ className }: RecordButtonProps) => {
  const phase = useRecorder((state) => state.phase);
  const live = showsRecordingBar(phase);
  const shortcut = recorderHotkeyLabels(isMacPlatform()).record;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-keyshortcuts={ariaKeyShortcuts(shortcut)}
          aria-label={live ? "Recording in progress" : "New recording"}
          className={cn(
            "bs-over-drag relative flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 disabled:cursor-default",
            live
              ? "bg-red-500/12 text-red-600 dark:bg-red-500/18 dark:text-red-400"
              : "text-red-600 hover:bg-red-500/10 dark:text-red-400",
            className
          )}
          disabled={live}
          onClick={() => {
            playClick();
            openRecorder();
          }}
          onMouseDown={(event) => event.stopPropagation()}
          style={noDrag}
          type="button"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2.5 shrink-0 rounded-full bg-red-600 shadow-[0_0_0_3px_rgb(239_68_68/0.2)] dark:bg-red-500",
              live && "animate-pulse"
            )}
          />
          {live ? "Recording" : "Record"}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {live ? "Use the recording bar to stop" : `New recording (${shortcut})`}
      </TooltipContent>
    </Tooltip>
  );
};
