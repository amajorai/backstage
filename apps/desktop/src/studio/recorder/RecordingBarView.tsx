import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
import { Button } from "@repo/ui/button";
import {
  Loader2,
  MicOff,
  Pause,
  Play,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { LevelMeter } from "@/studio/recorder/LevelMeter";
import { formatElapsed } from "@/studio/recorder/recording-math";

export interface RecordingBarViewProps {
  phase: "recording" | "paused" | "finishing";
  elapsedMs: number;
  /** The recording microphone, for the meter; null when recording without one. */
  microphoneStream: MediaStream | null;
  /** True while ffmpeg reports newly dropped frames. */
  droppingFrames: boolean;
  droppedFrames: number;
  /** A pause or resume that failed. */
  actionError: string | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDiscard: () => void;
  className?: string;
}

const Divider = () => (
  <span
    aria-hidden="true"
    className="mx-1 h-5 w-px shrink-0 bg-foreground/10"
  />
);

interface LiveControlsProps {
  paused: boolean;
  microphoneStream: MediaStream | null;
  droppingFrames: boolean;
  droppedFrames: number;
  actionError: string | null;
  onPause: () => void;
  onResume: () => void;
  onAskDiscard: () => void;
}

/** Meter, warnings, pause/resume and discard: shown while not finishing. */
const LiveControls = ({
  paused,
  microphoneStream,
  droppingFrames,
  droppedFrames,
  actionError,
  onPause,
  onResume,
  onAskDiscard,
}: LiveControlsProps) => (
  <>
    <Divider />
    <span
      className="flex items-center px-1.5"
      title={microphoneStream ? "Microphone level" : "No microphone"}
    >
      {microphoneStream ? (
        <LevelMeter stream={microphoneStream} variant="bars" />
      ) : (
        <MicOff
          aria-label="No microphone"
          className="size-4 text-muted-foreground"
        />
      )}
    </span>
    {droppingFrames ? (
      <output
        className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-[11px] text-amber-600 dark:text-amber-400"
        title={`${droppedFrames} frames were dropped. Close heavy apps or record at 30 fps.`}
      >
        <TriangleAlert aria-hidden="true" className="size-3" />
        Dropping frames
      </output>
    ) : null}
    {actionError ? (
      <span className="flex items-center px-1" role="alert" title={actionError}>
        <TriangleAlert
          aria-label={actionError}
          className="size-4 text-destructive"
        />
      </span>
    ) : null}
    <Divider />
    <Button
      aria-label={paused ? "Resume recording" : "Pause recording"}
      className="rounded-full"
      onClick={paused ? onResume : onPause}
      size="icon-sm"
      title={paused ? "Resume" : "Pause"}
      variant="ghost"
    >
      {paused ? <Play /> : <Pause />}
    </Button>
    <Button
      aria-label="Discard recording"
      className="rounded-full text-muted-foreground hover:text-destructive"
      onClick={onAskDiscard}
      size="icon-sm"
      title="Discard"
      variant="ghost"
    >
      <Trash2 />
    </Button>
  </>
);

/**
 * The recording controls, as pure props in and callbacks out. No store and
 * no Tauri here, so the same strip can later move unchanged into its own
 * always-on-top window that is excluded from capture.
 *
 * The buttons play no click sounds: a sound would be picked up by the
 * microphone that is recording.
 */
export const RecordingBarView = ({
  phase,
  elapsedMs,
  microphoneStream,
  droppingFrames,
  droppedFrames,
  actionError,
  onPause,
  onResume,
  onStop,
  onDiscard,
  className,
}: RecordingBarViewProps) => {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const paused = phase === "paused";
  const finishing = phase === "finishing";

  return (
    <div
      aria-label="Recording controls"
      className={cn(
        "flex h-12 select-none items-center gap-1 rounded-full bg-popover/90 py-1.5 pr-2 pl-1.5 text-popover-foreground shadow-2xl ring-1 ring-foreground/10 backdrop-blur-xl",
        className
      )}
      role="toolbar"
    >
      <Button
        aria-label="Stop recording and open it in the editor"
        className="size-9 rounded-full bg-red-500 text-white hover:bg-red-600"
        disabled={finishing}
        onClick={onStop}
        size="icon"
        title="Stop and open in the editor"
      >
        {finishing ? (
          <Loader2 className="animate-spin" />
        ) : (
          <span aria-hidden="true" className="size-3 rounded-[3px] bg-white" />
        )}
      </Button>

      <div className="flex min-w-[4.5rem] items-center gap-2 px-2">
        <span
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 rounded-full",
            paused ? "bg-amber-500" : "animate-pulse bg-red-500",
            finishing && "animate-none bg-muted-foreground"
          )}
        />
        <span
          aria-label={
            finishing ? "Saving" : `Recorded ${formatElapsed(elapsedMs)}`
          }
          className="font-medium text-sm tabular-nums"
          role="timer"
        >
          {finishing ? "Saving" : formatElapsed(elapsedMs)}
        </span>
      </div>

      {finishing ? null : (
        <LiveControls
          actionError={actionError}
          droppedFrames={droppedFrames}
          droppingFrames={droppingFrames}
          microphoneStream={microphoneStream}
          onAskDiscard={() => setConfirmingDiscard(true)}
          onPause={onPause}
          onResume={onResume}
          paused={paused}
        />
      )}

      <AlertDialog onOpenChange={setConfirmingDiscard} open={confirmingDiscard}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this recording?</AlertDialogTitle>
            <AlertDialogDescription>
              The recording stops and its files are deleted. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep recording</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmingDiscard(false);
                onDiscard();
              }}
              variant="destructive"
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
