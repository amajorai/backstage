import { useEffect, useRef, useState } from "react";
import { sileo } from "sileo";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { RecordingBarView } from "@/studio/recorder/RecordingBarView";
import { showsRecordingBar } from "@/studio/recorder/recorder-phase";
import {
  displayElapsedMs,
  headTrimMs,
  isDroppingFrames,
} from "@/studio/recorder/recording-math";
import { recorderStore, useRecorder } from "@/studio/stores/recorder-store";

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

const stopRecording = async (): Promise<void> => {
  const output = await recorderStore.getState().stop();
  if (!output) {
    // The failure is reported by the phase watcher in `RecordingBar`.
    return;
  }
  sounds.success();
  sileo.success({ title: "Recording saved", description: output.project.name });
  for (const warning of output.warnings) {
    sileo.warning({
      title: "Part of the recording is missing",
      description: warning,
    });
  }
};

const discardRecording = async (): Promise<void> => {
  await recorderStore.getState().discard();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    sileo.error({
      title: "Recording discarded with a problem",
      description: error,
    });
  } else {
    sileo.info({ title: "Recording discarded" });
  }
};

const restartRecording = async (): Promise<void> => {
  await recorderStore.getState().restart();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    sileo.error({
      title: "The recording could not restart",
      description: error,
    });
  }
};

const logFailure = (action: string) => (error: unknown) => {
  logger.error({ err: error }, `[Recorder] ${action} failed`);
};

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
      sounds.error();
      sileo.error({
        title: "The recording stopped",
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

  return (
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
      microphoneStream={microphoneStream}
      onDiscard={() => {
        discardRecording().catch(logFailure("discard"));
      }}
      onPause={() => {
        recorderStore.getState().pause().catch(logFailure("pause"));
      }}
      onRestart={() => {
        restartRecording().catch(logFailure("restart"));
      }}
      onResume={() => {
        recorderStore.getState().resume().catch(logFailure("resume"));
      }}
      onStop={() => {
        stopRecording().catch(logFailure("stop"));
      }}
      phase={phase}
    />
  );
};
