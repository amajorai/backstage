// biome-ignore-all lint/style/useFilenamingConvention: the studio components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useRef, useState } from "react";
import { error as errorSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { CaptureLostNotice } from "@/studio/recorder/capture-lost-notice";
import { RecordingBarView } from "@/studio/recorder/RecordingBarView";
import {
  discardRecordingWithFeedback,
  logRecorderFailure as logFailure,
  restartRecordingWithFeedback,
  stopRecordingWithFeedback,
} from "@/studio/recorder/recorder-actions";
import {
  isMacPlatform,
  recorderHotkeyLabels,
  recordingBarHotkeyLabels,
  unavailableHotkeyNotice,
} from "@/studio/recorder/recorder-hotkeys";
import { showsRecordingBar } from "@/studio/recorder/recorder-phase";
import {
  displayElapsedMs,
  headTrimMs,
  isDroppingFrames,
} from "@/studio/recorder/recording-math";
import { recorderStore, useRecorder } from "@/studio/stores/recorder-store";
import { takeDeviceNotice } from "@/studio/stores/recorder-store/setup";

interface RecordingBarProps {
  /**
   * Float at the bottom centre of the window (default). Pass false to place
   * the bar yourself, for example in a separate recorder window.
   */
  floating?: boolean;
  className?: string;
}

/** How often the elapsed time and the dropped-frame warning refresh. */
const TICK_MS = 250;

/**
 * The control strip shown whenever a recording runs, is paused or is being
 * saved. Mount it ONCE near the root of the main window, outside any tab, so
 * it is visible on every screen of the app.
 */
export const RecordingBar = ({
  floating = true,
  className,
}: RecordingBarProps) => {
  const phase = useRecorder((state) => state.phase);
  const status = useRecorder((state) => state.status);
  const statusReceivedAtMs = useRecorder((state) => state.statusReceivedAtMs);
  const session = useRecorder((state) => state.session);
  const countdownEndEpochMs = useRecorder((state) => state.countdownEndEpochMs);
  const microphoneStream = useRecorder((state) => state.microphoneStream);
  const dropped = useRecorder((state) => state.dropped);
  const actionError = useRecorder((state) => state.actionError);
  const systemAudioNotice = useRecorder((state) => state.systemAudioNotice);
  const deviceNotice = useRecorder(takeDeviceNotice);
  const visible = showsRecordingBar(phase);
  const [now, setNow] = useState(() => Date.now());

  // A session may start without the dialog (later: an agent tool).
  useEffect(() => {
    recorderStore.getState().connect().catch(logFailure("connect"));
  }, []);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [visible]);

  // A session that failed while the bar was up (stop failed, ffmpeg died):
  // the bar goes away, so say why.
  const previousPhase = useRef(phase);
  useEffect(() => {
    const before = previousPhase.current;
    previousPhase.current = phase;
    if (phase === "error" && showsRecordingBar(before)) {
      errorSound();
      toast.error("The recording stopped", {
        description: recorderStore.getState().error ?? undefined,
      });
    }
  }, [phase]);

  if (
    !(
      visible &&
      (phase === "recording" || phase === "paused" || phase === "finishing")
    )
  ) {
    return null;
  }

  const headMs = session
    ? headTrimMs(
        countdownEndEpochMs,
        session.startedAtEpochMs,
        Number.POSITIVE_INFINITY
      )
    : 0;
  const elapsedMs = displayElapsedMs({
    elapsedMs: status?.elapsedMs ?? 0,
    receivedAtMs: statusReceivedAtMs,
    nowMs: now,
    running: phase === "recording" && status?.phase === "recording",
    headMs,
  });

  const inAppHotkeys = recorderHotkeyLabels(isMacPlatform());
  const notices = [
    deviceNotice,
    systemAudioNotice,
    unavailableHotkeyNotice(inAppHotkeys, session?.hotkeys),
  ].filter((text): text is string => Boolean(text));

  return (
    <>
      <CaptureLostNotice floating={floating} phase={phase} status={status} />
      <RecordingBarView
        actionError={actionError}
        className={cn(
          floating &&
            "fade-in slide-in-from-bottom-4 fixed bottom-6 left-1/2 z-50 -translate-x-1/2 animate-in duration-300",
          className
        )}
        droppedFrames={dropped.count}
        droppingFrames={isDroppingFrames(dropped, now)}
        elapsedMs={elapsedMs}
        hotkeys={recordingBarHotkeyLabels(inAppHotkeys, session?.hotkeys)}
        microphoneStream={microphoneStream}
        notice={notices.length > 0 ? notices.join(" ") : null}
        onDiscard={() => {
          discardRecordingWithFeedback().catch(logFailure("discard"));
        }}
        onPause={() => {
          recorderStore.getState().pause().catch(logFailure("pause"));
        }}
        onRestart={() => {
          restartRecordingWithFeedback().catch(logFailure("restart"));
        }}
        onResume={() => {
          recorderStore.getState().resume().catch(logFailure("resume"));
        }}
        onStop={() => {
          stopRecordingWithFeedback().catch(logFailure("stop"));
        }}
        phase={phase}
      />
    </>
  );
};
