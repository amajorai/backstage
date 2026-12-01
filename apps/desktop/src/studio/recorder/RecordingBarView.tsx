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
import { Kbd } from "@repo/ui/kbd";
import {
  Loader2,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { LevelMeter } from "@/studio/recorder/LevelMeter";
import {
  ariaKeyShortcuts,
  type RecorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";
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
  /**
   * Something the user should know that does not stop the take: system audio
   * missing or lost, a system-wide key held by another program.
   */
  notice?: string | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDiscard: () => void;
  /** Throws this take away and records again with the same setup. */
  onRestart: () => void;
  /** Shortcut labels; shown on the bar and in the button tooltips. */
  hotkeys?: RecorderHotkeyLabels;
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
  notice: string | null;
  onPause: () => void;
  onResume: () => void;
  onAskDiscard: () => void;
  onAskRestart: () => void;
  hotkeys?: RecorderHotkeyLabels;
}

const withShortcut = (label: string, shortcut: string | undefined): string =>
  shortcut ? `${label} (${shortcut})` : label;

interface HotkeyHintProps {
  hotkeys: RecorderHotkeyLabels;
  paused: boolean;
}

/** The pause and stop shortcuts, visible while recording. */
const HotkeyHint = ({ hotkeys, paused }: HotkeyHintProps) => (
  <span className="hidden items-center gap-1.5 px-1.5 text-[11px] text-muted-foreground md:flex">
    <Kbd>{hotkeys.pause}</Kbd>
    {paused ? "resume" : "pause"}
    <Kbd className="ml-1">{hotkeys.stop}</Kbd>
    stop
  </span>
);

/** Meter, warnings, pause/resume and discard: shown while not finishing. */
const LiveControls = ({
  paused,
  microphoneStream,
  droppingFrames,
  droppedFrames,
  actionError,
  notice,
  onPause,
  onResume,
  onAskDiscard,
  onAskRestart,
  hotkeys,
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
    {notice ? (
      <output className="flex items-center px-1" title={notice}>
        <TriangleAlert
          aria-label={notice}
          className="size-4 text-amber-600 dark:text-amber-400"
        />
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
    <Button
      aria-keyshortcuts={hotkeys ? ariaKeyShortcuts(hotkeys.pause) : undefined}
      aria-label={paused ? "Resume recording" : "Pause recording"}
      className="rounded-full"
      onClick={paused ? onResume : onPause}
      size="icon-sm"
      title={withShortcut(paused ? "Resume" : "Pause", hotkeys?.pause)}
      variant="ghost"
    >
      {paused ? <Play /> : <Pause />}
    </Button>
    <Button
      aria-label="Restart recording"
      className="rounded-full text-muted-foreground"
      onClick={onAskRestart}
      size="icon-sm"
      title="Restart"
      variant="ghost"
    >
      <RotateCcw />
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
    {hotkeys ? <HotkeyHint hotkeys={hotkeys} paused={paused} /> : null}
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
  notice = null,
  onPause,
  onResume,
  onStop,
  onDiscard,
  onRestart,
  hotkeys,
  className,
}: RecordingBarViewProps) => {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const paused = phase === "paused";
  const finishing = phase === "finishing";

  // The studio's "on air" light: red while live, amber when paused, off while saving.
  let lightLabel = "On air";
  let lightTone =
    "bg-red-500/12 text-red-600 dark:bg-red-500/18 dark:text-red-400";
  if (finishing) {
    lightLabel = "Saving";
    lightTone = "bg-foreground/8 text-muted-foreground";
  } else if (paused) {
    lightLabel = "Paused";
    lightTone =
      "bg-amber-500/15 text-amber-700 dark:bg-amber-500/18 dark:text-amber-300";
  }

  return (
    <div
      aria-label="Recording controls"
      className={cn(
        "flex h-14 select-none items-center gap-1 rounded-full bg-popover py-2 pr-2 pl-2 text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.45)] ring-1 ring-foreground/10",
        className
      )}
      role="toolbar"
    >
      <div className="flex items-center gap-2.5 pr-2 pl-1">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-full px-2.5 font-semibold text-[11px] uppercase tracking-[0.08em]",
            lightTone
          )}
        >
          <span
            className={cn(
              "size-2 shrink-0 rounded-full bg-current",
              !(paused || finishing) &&
                "animate-pulse shadow-[0_0_0_3px_rgb(239_68_68/0.25)]"
            )}
          />
          {lightLabel}
        </span>
        <span
          aria-label={
            finishing ? "Saving" : `Recorded ${formatElapsed(elapsedMs)}`
          }
          className="min-w-[3.25rem] font-semibold text-[15px] tabular-nums tracking-tight"
          role="timer"
        >
          {formatElapsed(elapsedMs)}
        </span>
      </div>

      {finishing ? null : (
        <LiveControls
          actionError={actionError}
          droppedFrames={droppedFrames}
          droppingFrames={droppingFrames}
          hotkeys={hotkeys}
          microphoneStream={microphoneStream}
          notice={notice}
          onAskDiscard={() => setConfirmingDiscard(true)}
          onAskRestart={() => setConfirmingRestart(true)}
          onPause={onPause}
          onResume={onResume}
          paused={paused}
        />
      )}

      <Divider />
      <Button
        aria-keyshortcuts={hotkeys ? ariaKeyShortcuts(hotkeys.stop) : undefined}
        aria-label="Stop recording and open it in the editor"
        className="size-10 rounded-full bg-red-600 text-white shadow-[0_0_0_4px_rgb(239_68_68/0.18)] hover:bg-red-700 focus-visible:shadow-[0_0_0_4px_rgb(239_68_68/0.35)]"
        disabled={finishing}
        onClick={onStop}
        size="icon"
        title={withShortcut("Stop and open in the editor", hotkeys?.stop)}
      >
        {finishing ? (
          <Loader2 className="animate-spin" />
        ) : (
          <span
            aria-hidden="true"
            className="size-3.5 rounded-[3px] bg-white"
          />
        )}
      </Button>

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

      <AlertDialog onOpenChange={setConfirmingRestart} open={confirmingRestart}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Start this take again?</AlertDialogTitle>
            <AlertDialogDescription>
              What was recorded so far is deleted, and a new recording starts
              with the same screen, camera and microphone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep recording</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmingRestart(false);
                onRestart();
              }}
            >
              Restart
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
