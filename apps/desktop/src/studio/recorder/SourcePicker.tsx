import { AppWindow, Loader2, Monitor, SquareDashed } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import { DisplayMap } from "@/studio/recorder/DisplayMap";
import {
  defaultRegionTarget,
  RegionPicker,
} from "@/studio/recorder/RegionPicker";
import { useCaptureSources } from "@/studio/recorder/use-capture-sources";
import { WindowList } from "@/studio/recorder/WindowList";

export type SourceMode = "display" | "window" | "region";

interface SourcePickerProps {
  enabled: boolean;
  target: CaptureTarget | null;
  onTargetChange: (target: CaptureTarget | null) => void;
  /** Hide the Window tab when the platform cannot capture one window. */
  windowCapture: boolean;
  regionCapture: boolean;
  disabled?: boolean;
}

const PANEL_HEIGHT = 236;

const TABS: readonly { mode: SourceMode; label: string; icon: ReactNode }[] = [
  {
    mode: "display",
    label: "Screen",
    icon: <Monitor aria-hidden="true" className="size-3.5" />,
  },
  {
    mode: "window",
    label: "Window",
    icon: <AppWindow aria-hidden="true" className="size-3.5" />,
  },
  {
    mode: "region",
    label: "Region",
    icon: <SquareDashed aria-hidden="true" className="size-3.5" />,
  },
];

const primaryDisplay = (
  displays: readonly CaptureDisplay[]
): CaptureDisplay | undefined =>
  displays.find((display) => display.isPrimary) ?? displays[0];

/** True when a target still points at something that exists. */
const targetIsValid = (
  target: CaptureTarget | null,
  displays: readonly CaptureDisplay[]
): boolean => {
  if (!target) {
    return false;
  }
  if (target.kind === "window") {
    return true;
  }
  return displays.some((display) => display.id === target.displayId);
};

/** What to record: a whole screen, one window, or a region of a screen. */
export const SourcePicker = ({
  enabled,
  target,
  onTargetChange,
  windowCapture,
  regionCapture,
  disabled = false,
}: SourcePickerProps) => {
  const [mode, setMode] = useState<SourceMode>(target?.kind ?? "display");
  const sources = useCaptureSources(enabled, mode === "window");
  const { displays } = sources;

  // Pick the main display when nothing (or a display that is gone) is chosen.
  useEffect(() => {
    if (displays.length === 0 || mode === "window") {
      return;
    }
    if (!targetIsValid(target, displays)) {
      const display = primaryDisplay(displays);
      if (display) {
        onTargetChange(
          mode === "region"
            ? defaultRegionTarget(display)
            : { kind: "display", displayId: display.id }
        );
      }
    }
  }, [displays, mode, target, onTargetChange]);

  const tabs = TABS.filter(
    (tab) =>
      (tab.mode !== "window" || windowCapture) &&
      (tab.mode !== "region" || regionCapture)
  );

  const switchMode = (next: SourceMode): void => {
    if (next === mode) {
      return;
    }
    sounds.click();
    setMode(next);
    const display =
      displays.find(
        (item) =>
          target && "displayId" in target && item.id === target.displayId
      ) ?? primaryDisplay(displays);
    if (next === "window") {
      onTargetChange(null);
    } else if (display) {
      onTargetChange(
        next === "region"
          ? defaultRegionTarget(display)
          : { kind: "display", displayId: display.id }
      );
    }
  };

  let panel: ReactNode;
  if (sources.displaysError) {
    panel = (
      <p
        className="flex items-center justify-center rounded-3xl bg-muted/40 px-6 text-center text-destructive text-sm"
        role="alert"
        style={{ height: PANEL_HEIGHT }}
      >
        {sources.displaysError}
      </p>
    );
  } else if (displays.length === 0) {
    panel = (
      <div
        className="flex items-center justify-center rounded-3xl bg-muted/40 text-muted-foreground"
        style={{ height: PANEL_HEIGHT }}
      >
        <Loader2 aria-hidden="true" className="size-5 animate-spin" />
        <span className="sr-only">Loading displays</span>
      </div>
    );
  } else if (mode === "window") {
    panel = (
      <WindowList
        disabled={disabled}
        error={sources.windowsError}
        height={PANEL_HEIGHT}
        loading={sources.windowsLoading}
        onRefresh={sources.refreshWindows}
        onSelect={(windowId) => onTargetChange({ kind: "window", windowId })}
        selectedId={target?.kind === "window" ? target.windowId : null}
        windows={sources.windows}
      />
    );
  } else if (mode === "region") {
    panel = (
      <RegionPicker
        disabled={disabled}
        displays={displays}
        height={PANEL_HEIGHT}
        onChange={onTargetChange}
        value={target?.kind === "region" ? target : null}
      />
    );
  } else {
    panel = (
      <DisplayMap
        disabled={disabled}
        displays={displays}
        height={PANEL_HEIGHT}
        onSelect={(displayId) => onTargetChange({ kind: "display", displayId })}
        selectedId={target?.kind === "display" ? target.displayId : null}
      />
    );
  }

  return (
    <section
      aria-label="What to record"
      className="flex min-w-0 flex-col gap-3"
    >
      <div
        aria-label="Source"
        className="flex gap-1 self-start rounded-full bg-muted/60 p-1"
        role="tablist"
      >
        {tabs.map((tab) => {
          const selected = tab.mode === mode;
          return (
            <button
              aria-selected={selected}
              className={cn(
                "flex h-8 select-none items-center gap-1.5 rounded-full px-3.5 font-medium text-sm transition-colors disabled:opacity-50",
                selected
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              disabled={disabled}
              key={tab.mode}
              onClick={() => switchMode(tab.mode)}
              role="tab"
              type="button"
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>
      {panel}
    </section>
  );
};
