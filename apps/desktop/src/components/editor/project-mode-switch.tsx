import { Film, ImageIcon } from "lucide-react";
import { useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { ProjectMode } from "@/studio/studio-actions";

const MODES: { value: ProjectMode; label: string; icon: typeof Film }[] = [
  { value: "image", label: "Image", icon: ImageIcon },
  { value: "timeline", label: "Timeline", icon: Film },
];

interface ProjectModeSwitchProps {
  /** The mode this editor shows. */
  mode: ProjectMode;
  /** Opens the project in the other mode. */
  onSwitch: () => Promise<unknown>;
}

/**
 * Image | Timeline: the same switch in the image editor and the video editor,
 * so one project moves between a design and a video like in Canva.
 */
export const ProjectModeSwitch = ({
  mode,
  onSwitch,
}: ProjectModeSwitchProps) => {
  const [busy, setBusy] = useState(false);
  return (
    <fieldset
      aria-label="Edit as"
      className="m-0 flex min-w-0 items-center gap-0.5 rounded-xl border-0 bg-muted/60 p-0.5"
    >
      {MODES.map(({ value, label, icon: Icon }) => {
        const selected = value === mode;
        return (
          <button
            aria-pressed={selected}
            className={cn(
              "flex h-7 select-none items-center gap-1.5 rounded-[10px] px-2.5 text-xs transition-colors disabled:cursor-progress",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
            disabled={busy && !selected}
            key={value}
            onClick={async () => {
              if (selected || busy) {
                return;
              }
              playClick();
              setBusy(true);
              try {
                await onSwitch();
              } finally {
                setBusy(false);
              }
            }}
            title={
              value === "timeline"
                ? "Edit this project as a video on the timeline"
                : "Edit this project as an image"
            }
            type="button"
          >
            <Icon className="size-3.5" />
            <span className="group-data-[tight]/title-bar:sr-only">
              {label}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
};
