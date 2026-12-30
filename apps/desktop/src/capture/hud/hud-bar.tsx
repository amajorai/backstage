import { CountdownBar } from "@/capture/hud/CountdownBar";
import { send } from "@/capture/hud/hud-actions";
import { type HudView, hudElapsedMs } from "@/capture/hud/hud-model";
import { IdleBar } from "@/capture/hud/idle-bar";
import { LiveBar } from "@/capture/hud/live-bar";
import type { CaptureHudState } from "@/capture/protocol";

interface HudBarProps {
  state: CaptureHudState;
  view: HudView;
  /** Clock for the recorded time, ticking while recording. */
  now: number;
  busy: boolean;
  /** The display picker is open above the toolbar. */
  pickingDisplay: boolean;
  onPickDisplay: () => void;
  onHide: () => void;
  onRecord: () => void;
  onScreenshot: () => void;
}

/**
 * The toolbar bar for the recorder's step: the countdown, the recording
 * controls, or the idle choices.
 */
export const HudBar = ({
  state,
  view,
  now,
  busy,
  pickingDisplay,
  onHide,
  onPickDisplay,
  onRecord,
  onScreenshot,
}: HudBarProps) => {
  if (view === "countdown") {
    return (
      <CountdownBar
        onCancel={() => send({ type: "cancelCountdown" })}
        remaining={state.countdownRemaining}
      />
    );
  }
  if (
    (view === "live" || view === "finishing") &&
    (state.phase === "recording" ||
      state.phase === "paused" ||
      state.phase === "finishing")
  ) {
    return (
      <LiveBar
        actionError={state.actionError}
        askDiscard={state.askDiscard}
        discardShortcut={state.hotkeys.cancel}
        droppingFrames={state.droppingFrames}
        elapsedMs={hudElapsedMs(state.elapsed, now)}
        microphone={state.microphoneDeviceId !== null}
        onDiscard={() => send({ type: "discard" })}
        onKeep={() => send({ type: "keepTake" })}
        onPause={() => send({ type: "pause" })}
        onRestart={() => send({ type: "restart" })}
        onResume={() => send({ type: "resume" })}
        onStop={() => send({ type: "stop" })}
        pauseShortcut={state.hotkeys.pause}
        phase={state.phase}
        stopShortcut={state.hotkeys.stop}
      />
    );
  }
  return (
    <IdleBar
      busy={busy}
      onHide={onHide}
      onPickDisplay={onPickDisplay}
      onRecord={onRecord}
      onScreenshot={onScreenshot}
      pickingDisplay={pickingDisplay}
      state={state}
    />
  );
};
