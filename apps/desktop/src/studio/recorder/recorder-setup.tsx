import { Button } from "@repo/ui/button";
import { Kbd } from "@repo/ui/kbd";
import { Switch } from "@repo/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { Mic, RotateCcw, TriangleAlert, Video, Volume2 } from "lucide-react";
import { click as playClick } from "@/lib/sounds";
import {
  SegmentedField,
  type SegmentedOption,
} from "@/studio/components/SegmentedField";
import type { CaptureCapabilities } from "@/studio/lib/native";
import { CameraBubble } from "@/studio/recorder/CameraBubble";
import { DeviceSelect } from "@/studio/recorder/DeviceSelect";
import { LevelMeter } from "@/studio/recorder/LevelMeter";
import { SourcePicker } from "@/studio/recorder/SourcePicker";
import { useMediaDevices } from "@/studio/recorder/use-media-devices";
import { recorderStore, useRecorder } from "@/studio/stores/recorder-store";
import type {
  CountdownSeconds,
  RecorderFps,
} from "@/studio/stores/recorder-store/types";

interface RecorderSetupProps {
  capabilities: CaptureCapabilities;
  onStart: () => void;
}

const FPS_OPTIONS: readonly SegmentedOption<string>[] = [
  { value: "30", label: "30 fps" },
  { value: "60", label: "60 fps" },
];

const COUNTDOWN_OPTIONS: readonly SegmentedOption<string>[] = [
  { value: "0", label: "Off" },
  { value: "3", label: "3 s" },
  { value: "5", label: "5 s" },
];

const toFps = (value: string): RecorderFps => (value === "30" ? 30 : 60);
const toCountdown = (value: string): CountdownSeconds => {
  if (value === "0") {
    return 0;
  }
  return value === "5" ? 5 : 3;
};

/**
 * Why the system audio switch is off on this computer. Rust records the
 * sound the computer plays through WASAPI loopback, which exists on Windows
 * only; `capabilities.systemAudio` is false on macOS and Linux.
 */
const SYSTEM_AUDIO_UNAVAILABLE =
  "Recording the sound your computer plays works on Windows only. Your microphone is recorded.";

const SYSTEM_AUDIO_HINT =
  "Records the sound your computer plays, such as video calls, music and app sounds.";

interface SystemAudioRowProps {
  available: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/** System audio: a working switch where Rust can capture it, an honest note where not. */
const SystemAudioRow = ({
  available,
  checked,
  onCheckedChange,
}: SystemAudioRowProps) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <Volume2 aria-hidden="true" className="size-3.5" />
          System audio
        </span>
        <Switch
          aria-label="Record system audio"
          checked={available && checked}
          disabled={!available}
          onCheckedChange={onCheckedChange}
        />
      </div>
    </TooltipTrigger>
    <TooltipContent className="max-w-64">
      {available ? SYSTEM_AUDIO_HINT : SYSTEM_AUDIO_UNAVAILABLE}
    </TooltipContent>
  </Tooltip>
);

/** The setup surface: source, camera, microphone, options and Start. */
export const RecorderSetup = ({
  capabilities,
  onStart,
}: RecorderSetupProps) => {
  const actions = recorderStore.getState();
  const phase = useRecorder((state) => state.phase);
  const error = useRecorder((state) => state.error);
  const target = useRecorder((state) => state.target);
  const fps = useRecorder((state) => state.fps);
  const countdownSeconds = useRecorder((state) => state.countdownSeconds);
  const systemAudio = useRecorder((state) => state.systemAudio);
  const cameraDeviceId = useRecorder((state) => state.cameraDeviceId);
  const microphoneDeviceId = useRecorder((state) => state.microphoneDeviceId);
  const cameraStream = useRecorder((state) => state.cameraStream);
  const microphoneStream = useRecorder((state) => state.microphoneStream);
  const cameraPending = useRecorder((state) => state.cameraPending);
  const cameraError = useRecorder((state) => state.cameraError);
  const microphoneError = useRecorder((state) => state.microphoneError);
  const devices = useMediaDevices(
    true,
    `${cameraStream?.id}:${microphoneStream?.id}`
  );

  const inError = phase === "error";
  const canStart = phase === "setup" && target !== null;

  return (
    <>
      {inError && error ? (
        <div
          className="mx-6 flex shrink-0 items-start gap-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm"
          role="alert"
        >
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-destructive"
          />
          <p className="flex-1 text-foreground leading-snug">{error}</p>
          <Button
            onClick={() => {
              playClick();
              actions.openSetup();
            }}
            size="xs"
            variant="outline"
          >
            <RotateCcw />
            Try again
          </Button>
        </div>
      ) : null}

      <div className="grid not-in-drawer:min-h-24 grid-cols-1 gap-6 not-in-drawer:overflow-y-auto px-6 pb-6 sm:grid-cols-[minmax(0,1fr)_15rem]">
        <SourcePicker
          enabled
          onTargetChange={actions.setTarget}
          regionCapture={capabilities.region}
          target={target}
          windowCapture={capabilities.window}
        />

        <aside
          aria-label="Camera, microphone and options"
          className="flex flex-col gap-5"
        >
          <div className="flex flex-col gap-3">
            <div className="flex justify-center">
              <CameraBubble
                className="size-24"
                pending={cameraPending}
                stream={cameraStream}
              />
            </div>
            <DeviceSelect
              defaultLabel="Default camera"
              disabled={!devices.supported || inError}
              error={cameraError}
              icon={<Video aria-hidden="true" className="size-3.5" />}
              label="Camera"
              noneLabel="No camera"
              onChange={actions.setCameraDeviceId}
              options={devices.cameras}
              value={cameraDeviceId}
            />
          </div>

          <DeviceSelect
            defaultLabel="Default microphone"
            disabled={!devices.supported || inError}
            error={microphoneError}
            icon={<Mic aria-hidden="true" className="size-3.5" />}
            label="Microphone"
            noneLabel="No microphone"
            onChange={actions.setMicrophoneDeviceId}
            options={devices.microphones}
            value={microphoneDeviceId}
          >
            {microphoneDeviceId === null ? null : (
              <LevelMeter stream={microphoneStream} />
            )}
          </DeviceSelect>

          <SystemAudioRow
            available={capabilities.systemAudio}
            checked={systemAudio}
            onCheckedChange={actions.setSystemAudio}
          />

          <SegmentedField
            label="Frame rate"
            onChange={(value) => actions.setFps(toFps(value))}
            options={FPS_OPTIONS}
            value={String(fps)}
          />
          <SegmentedField
            label="Countdown"
            onChange={(value) =>
              actions.setCountdownSeconds(toCountdown(value))
            }
            options={COUNTDOWN_OPTIONS}
            value={String(countdownSeconds)}
          />
        </aside>
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-4 border-border border-t bg-muted/30 px-6 py-4">
        <p className="text-muted-foreground text-xs leading-snug">
          The camera and microphone are on only while this window is open and
          while you record. Nothing leaves your computer.
        </p>
        <Button
          className="shrink-0 gap-2 rounded-full bg-red-600 pr-2.5 pl-4 text-white shadow-[0_0_0_4px_rgb(239_68_68/0.16)] hover:bg-red-700 disabled:shadow-none"
          disabled={!canStart}
          onClick={() => {
            playClick();
            onStart();
          }}
          size="lg"
        >
          <span aria-hidden="true" className="size-2.5 rounded-full bg-white" />
          Start recording
          <Kbd className="bg-white/20 text-white">Enter</Kbd>
        </Button>
      </footer>
    </>
  );
};
