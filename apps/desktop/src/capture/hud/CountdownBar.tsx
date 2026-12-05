import { HUD_ENTER, Pill, TextButton } from "@/capture/hud/hud-ui";
import { cn } from "@/lib/utils";

interface CountdownBarProps {
  remaining: number;
  onCancel: () => void;
}

/** 3, 2, 1 in the toolbar, with Cancel (Escape, or the record shortcut). */
export const CountdownBar = ({ remaining, onCancel }: CountdownBarProps) => (
  <Pill className="gap-3 pr-2.5 pl-3" label="Countdown">
    <span
      aria-live="assertive"
      className="flex size-11 items-center justify-center rounded-full bg-red-600/15 ring-1 ring-red-500/30"
    >
      <span
        className={cn(
          "font-bold text-[26px] text-red-400 tabular-nums leading-none",
          HUD_ENTER
        )}
        key={remaining}
      >
        {remaining > 0 ? remaining : "●"}
      </span>
    </span>
    <span className="flex flex-col pr-1">
      <span className="font-semibold text-[14px] leading-tight">
        {remaining > 0 ? "Recording starts" : "Starting"}
      </span>
      <span className="text-[11px] text-muted-foreground leading-tight">
        Press Esc to cancel
      </span>
    </span>
    <TextButton aria-keyshortcuts="Escape" onClick={onCancel}>
      Cancel
    </TextButton>
  </Pill>
);
