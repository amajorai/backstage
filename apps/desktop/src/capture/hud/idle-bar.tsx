import {
  AppWindow,
  Camera,
  ChevronDown,
  ExternalLink,
  GripVertical,
  Mic,
  MicOff,
  Monitor,
  SquareDashed,
  Video,
  VideoOff,
  Volume2,
  VolumeOff,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { chooseMode, send } from "@/capture/hud/hud-actions";
import {
  DEVICE_DEFAULT,
  DEVICE_OFF,
  deviceFromSelectValue,
  deviceSelectValue,
  displayChoiceLabel,
} from "@/capture/hud/hud-model";
import {
  type ChipOption,
  Divider,
  IconButton,
  Pill,
  SelectChip,
  withShortcut,
} from "@/capture/hud/hud-ui";
import type { CaptureHudState } from "@/capture/protocol";
import { cn } from "@/lib/utils";
import type { OverlayMode } from "@/studio/lib/capture-native";
import type { DeviceOption } from "@/studio/recorder/use-media-devices";

const MODES: readonly {
  mode: OverlayMode;
  label: string;
  icon: ReactNode;
  key: string;
}[] = [
  { mode: "display", label: "Display", icon: <Monitor />, key: "1" },
  { mode: "window", label: "Window", icon: <AppWindow />, key: "2" },
  { mode: "area", label: "Area", icon: <SquareDashed />, key: "3" },
];

const deviceOptions = (
  devices: readonly DeviceOption[],
  off: string,
  fallback: string
): ChipOption[] => [
  { value: DEVICE_OFF, label: off },
  { value: DEVICE_DEFAULT, label: fallback },
  ...devices.map((device) => ({
    value: device.deviceId,
    label: device.label,
  })),
];

/** The shortcut of the Screenshot button in each mode. */
const screenshotShortcut = ({ hotkeys, mode }: CaptureHudState): string => {
  switch (mode) {
    case "display":
      return hotkeys.screenshotDisplay;
    case "window":
      return hotkeys.screenshotWindow;
    default:
      return hotkeys.screenshotArea;
  }
};

interface IdleBarProps {
  state: CaptureHudState;
  /** True while the overlay is being opened or a screenshot taken. */
  busy: boolean;
  /** The display picker is open above the toolbar. */
  pickingDisplay: boolean;
  onPickDisplay: () => void;
  onRecord: () => void;
  onScreenshot: () => void;
  onHide: () => void;
}

/** The toolbar before a take: what to record, devices, Record and Screenshot. */
export const IdleBar = ({
  state,
  busy,
  pickingDisplay,
  onPickDisplay,
  onRecord,
  onScreenshot,
  onHide,
}: IdleBarProps) => {
  const displayLabel = displayChoiceLabel(state.displays, state.displayChoice);
  const micValue = deviceSelectValue(state.microphoneDeviceId);
  const cameraValue = deviceSelectValue(state.cameraDeviceId);

  return (
    <Pill label="Capture toolbar">
      <span
        aria-hidden="true"
        className="flex h-9 w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground/70 active:cursor-grabbing [&_svg]:pointer-events-none"
        data-tauri-drag-region
        title="Drag to move"
      >
        <GripVertical className="size-4" />
      </span>

      <fieldset
        aria-label="What to record"
        className="flex h-10 items-center gap-0.5 rounded-full bg-foreground/[0.06] p-0.5"
      >
        {MODES.map(({ mode, label, icon, key }) => (
          <button
            aria-pressed={state.mode === mode}
            className={cn(
              "flex h-9 items-center gap-1.5 rounded-full px-3 font-medium text-[13px] outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring/60 [&_svg]:size-4",
              state.mode === mode
                ? "bg-foreground/14 text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
            key={mode}
            onClick={() => chooseMode(state, mode)}
            title={withShortcut(label, key)}
            type="button"
          >
            {icon}
            {label}
          </button>
        ))}
      </fieldset>

      {state.mode !== "window" && state.displays.length > 1 ? (
        <button
          aria-expanded={pickingDisplay}
          aria-label={`Display to record: ${displayLabel}`}
          className={cn(
            "flex h-9 max-w-[10.5rem] shrink-0 items-center gap-1.5 rounded-full pr-2 pl-2.5 text-[13px] text-foreground/90 outline-none transition-colors duration-100 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/60 [&_svg]:shrink-0",
            pickingDisplay && "bg-foreground/12"
          )}
          onClick={onPickDisplay}
          title="Display to record"
          type="button"
        >
          <Monitor aria-hidden="true" className="size-[18px]" />
          <span className="truncate">{displayLabel}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 opacity-60" />
        </button>
      ) : null}

      <Divider />

      <SelectChip
        dim={state.microphoneDeviceId === null}
        icon={state.microphoneDeviceId === null ? <MicOff /> : <Mic />}
        label="Microphone"
        onChange={(value) =>
          send({
            type: "setMicrophone",
            deviceId: deviceFromSelectValue(value),
          })
        }
        options={deviceOptions(
          state.microphones,
          "No microphone",
          "Default mic"
        )}
        value={micValue}
      />
      <SelectChip
        dim={state.cameraDeviceId === null}
        icon={state.cameraDeviceId === null ? <VideoOff /> : <Video />}
        label="Camera"
        onChange={(value) =>
          send({ type: "setCamera", deviceId: deviceFromSelectValue(value) })
        }
        options={deviceOptions(state.cameras, "No camera", "Default camera")}
        value={cameraValue}
      />
      {state.systemAudioSupported ? (
        <IconButton
          active={state.systemAudio}
          aria-pressed={state.systemAudio}
          label={
            state.systemAudio
              ? "Computer sound is recorded"
              : "Computer sound is not recorded"
          }
          onClick={() =>
            send({ type: "setSystemAudio", on: !state.systemAudio })
          }
          tone={state.systemAudio ? "default" : "muted"}
        >
          {state.systemAudio ? <Volume2 /> : <VolumeOff />}
        </IconButton>
      ) : null}

      <Divider />

      <button
        aria-keyshortcuts="Enter"
        className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-red-600 pr-4 pl-3.5 font-semibold text-[14px] text-white shadow-[0_0_0_4px_rgb(239_68_68/0.18)] outline-none transition-colors duration-100 hover:bg-red-700 focus-visible:shadow-[0_0_0_4px_rgb(239_68_68/0.4)] disabled:opacity-60"
        disabled={busy}
        onClick={onRecord}
        title={withShortcut("Record", state.hotkeys.record)}
        type="button"
      >
        <span aria-hidden="true" className="size-3 rounded-full bg-white" />
        Record
      </button>
      <IconButton
        disabled={busy}
        label="Screenshot"
        onClick={onScreenshot}
        shortcut={screenshotShortcut(state)}
      >
        <Camera />
      </IconButton>

      <Divider />

      <IconButton
        label="Open Backstage"
        onClick={() => send({ type: "openApp" })}
        tone="muted"
      >
        <ExternalLink />
      </IconButton>
      <IconButton
        label="Hide the toolbar"
        onClick={onHide}
        shortcut={state.hotkeys.toggleToolbar}
        tone="muted"
      >
        <X />
      </IconButton>
    </Pill>
  );
};

/** The mode a digit key picks in the idle toolbar, or null. */
export const modeForKey = (key: string): OverlayMode | null =>
  MODES.find((entry) => entry.key === key)?.mode ?? null;
