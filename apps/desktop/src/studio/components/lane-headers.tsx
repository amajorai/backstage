import { Eye, EyeOff, Lock, LockOpen, Volume2, VolumeX } from "lucide-react";
import type { ReactNode } from "react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { RULER_HEIGHT_PX } from "@/studio/components/timeline-geometry";
import type {
  LaneSwitch,
  TimelineLane,
} from "@/studio/components/timeline-lanes";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";
import type { MainTrackFlags } from "@/studio/types";

/** Width of the lane header column (CSS px). */
export const LANE_HEADER_WIDTH_PX = 140;

interface SwitchLook {
  /** Shown while the switch is on. */
  on: ReactNode;
  off: ReactNode;
  /**
   * Turning it on and off ("Hide", "Show"). The button's accessible name is
   * always the "on" one, with `aria-pressed` telling whether it is on.
   */
  turnOn: string;
  turnOff: string;
}

const SWITCH_LOOKS: Record<LaneSwitch, SwitchLook> = {
  hide: {
    on: <EyeOff />,
    off: <Eye />,
    turnOn: "Hide",
    turnOff: "Show",
  },
  mute: {
    on: <VolumeX />,
    off: <Volume2 />,
    turnOn: "Mute",
    turnOff: "Unmute",
  },
  lock: {
    on: <Lock />,
    off: <LockOpen />,
    turnOn: "Lock",
    turnOff: "Unlock",
  },
};

const isOn = (lane: TimelineLane, which: LaneSwitch): boolean => {
  if (which === "hide") {
    return lane.hidden;
  }
  return which === "mute" ? lane.muted : lane.locked;
};

/** The flag behind a switch of the video, zoom or sound lane. */
const mainFlag = (
  lane: TimelineLane,
  which: LaneSwitch
): keyof MainTrackFlags => {
  if (lane.kind === "sound") {
    return which === "mute" ? "muted" : "audioLocked";
  }
  if (lane.kind === "zoom") {
    return "zoomsLocked";
  }
  return which === "hide" ? "hidden" : "locked";
};

interface LaneHeaderProps {
  lane: TimelineLane;
}

const LaneHeader = ({ lane }: LaneHeaderProps) => {
  const store = useVideoEditorStore();

  const toggle = (which: LaneSwitch) => {
    playClick();
    const state = store.getState();
    const next = !isOn(lane, which);
    const label = `${next ? SWITCH_LOOKS[which].turnOn : SWITCH_LOOKS[which].turnOff} ${lane.label}`;
    if (lane.kind === "zoom" && which === "hide") {
      // The zoom lane's eye is the zoom switch of the edit.
      state.updateZoomSettings({ enabled: !next }, label);
      return;
    }
    const flag =
      lane.trackId === null
        ? mainFlag(lane, which)
        : {
            hide: "hidden" as const,
            mute: "muted" as const,
            lock: "locked" as const,
          }[which];
    state.setLaneFlags(lane.trackId ?? "main", { [flag]: next }, label);
  };

  const dimmed = lane.hidden || lane.muted;
  return (
    <div
      className="flex items-center gap-0.5 border-border/40 border-b pr-1 pl-2"
      data-lane={lane.kind}
      style={{ height: lane.height }}
    >
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-medium text-[11px]",
          dimmed ? "text-muted-foreground/60" : "text-muted-foreground"
        )}
        title={lane.label}
      >
        {lane.label}
      </span>
      {lane.switches.map((which) => {
        const on = isOn(lane, which);
        const look = SWITCH_LOOKS[which];
        const action = `${on ? look.turnOff : look.turnOn} ${lane.label}`;
        return (
          <button
            aria-label={`${look.turnOn} ${lane.label}`}
            aria-pressed={on}
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5",
              on ? "text-foreground" : "text-muted-foreground/70"
            )}
            key={which}
            onClick={() => toggle(which)}
            title={action}
            type="button"
          >
            {on ? look.on : look.off}
          </button>
        );
      })}
    </div>
  );
};

interface LaneHeadersProps {
  lanes: readonly TimelineLane[];
}

/**
 * The column left of the timeline lanes: each lane's name with its hide,
 * mute and lock switches.
 */
export const LaneHeaders = ({ lanes }: LaneHeadersProps) => (
  <fieldset
    aria-label="Timeline lanes"
    className="m-0 flex shrink-0 select-none flex-col border-0 bg-muted/20 p-0"
    style={{ width: LANE_HEADER_WIDTH_PX }}
  >
    <div className="bg-muted/30" style={{ height: RULER_HEIGHT_PX }} />
    {lanes.map((lane) => (
      <LaneHeader key={lane.key} lane={lane} />
    ))}
  </fieldset>
);
