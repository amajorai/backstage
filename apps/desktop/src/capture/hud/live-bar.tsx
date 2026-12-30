import {
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  Divider,
  HUD_ENTER,
  IconButton,
  Pill,
  TextButton,
  withShortcut,
} from "@/capture/hud/hud-ui";
import { cn } from "@/lib/utils";
import { formatElapsed } from "@/studio/recorder/recording-math";

interface LiveBarProps {
  phase: "recording" | "paused" | "finishing";
  elapsedMs: number;
  /** A microphone is part of the take. */
  microphone: boolean;
  droppingFrames: boolean;
  actionError: string | null;
  /** The system-wide key asked to delete the take: the question is up. */
  askDiscard: boolean;
  discardShortcut: string;
  pauseShortcut: string;
  stopShortcut: string;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRestart: () => void;
  onDiscard: () => void;
  /** The question of `askDiscard` was answered with "Keep recording". */
  onKeep: () => void;
}

/** The take action that waits for a yes inside the pill. */
type Confirming = "discard" | "restart";

/** The "on air" light: red while live, amber when paused, grey while saving. */
const OnAirLight = ({ phase }: { phase: LiveBarProps["phase"] }) => {
  const finishing = phase === "finishing";
  const paused = phase === "paused";
  let label = "On air";
  let tone = "bg-red-500/18 text-red-400";
  if (finishing) {
    label = "Saving";
    tone = "bg-foreground/8 text-muted-foreground";
  } else if (paused) {
    label = "Paused";
    tone = "bg-amber-500/18 text-amber-300";
  }
  return (
    <span
      className={cn(
        "flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-semibold text-[11px] uppercase tracking-[0.08em] transition-colors duration-100",
        tone
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full bg-current",
          !(paused || finishing) &&
            "animate-pulse shadow-[0_0_0_3px_rgb(239_68_68/0.25)]"
        )}
      />
      {label}
    </span>
  );
};

/** The question that replaces the controls until the user answers it. */
const ConfirmTake = ({
  confirming,
  onKeep,
  onConfirm,
}: {
  confirming: Confirming;
  onKeep: () => void;
  onConfirm: () => void;
}) => (
  <div className={cn("flex items-center gap-2 pl-1", HUD_ENTER)}>
    <Divider />
    <span className="pr-1 font-medium text-[13px]">
      {confirming === "discard"
        ? "Delete this take?"
        : "Start this take again?"}
    </span>
    <TextButton onClick={onKeep}>Keep recording</TextButton>
    <TextButton onClick={onConfirm} tone="danger">
      {confirming === "discard" ? "Discard" : "Restart"}
    </TextButton>
  </div>
);

interface LiveControlsProps {
  microphone: boolean;
  droppingFrames: boolean;
  actionError: string | null;
  paused: boolean;
  discardShortcut: string;
  pauseShortcut: string;
  onPause: () => void;
  onResume: () => void;
  /** Restart and Discard ask first: `ConfirmTake` takes over the pill. */
  onAsk: (action: Confirming) => void;
}

/** The microphone state, warnings, Pause or Resume, Restart and Discard. */
const LiveControls = ({
  microphone,
  droppingFrames,
  actionError,
  paused,
  discardShortcut,
  pauseShortcut,
  onPause,
  onResume,
  onAsk,
}: LiveControlsProps) => (
  <>
    <Divider />
    <span
      className="flex size-9 items-center justify-center text-muted-foreground"
      title={microphone ? "The microphone is recorded" : "No microphone"}
    >
      {microphone ? (
        <Mic aria-label="Microphone on" className="size-[18px]" />
      ) : (
        <MicOff aria-label="No microphone" className="size-[18px]" />
      )}
    </span>
    {droppingFrames ? (
      <output
        className="flex h-7 items-center gap-1 rounded-full bg-amber-500/15 px-2 font-medium text-[11px] text-amber-300"
        title="Frames are being dropped. Close heavy apps or record at 30 fps."
      >
        <TriangleAlert aria-hidden="true" className="size-3.5" />
        Dropping frames
      </output>
    ) : null}
    {actionError ? (
      <span
        className="flex size-9 items-center justify-center"
        role="alert"
        title={actionError}
      >
        <TriangleAlert
          aria-label={actionError}
          className="size-[18px] text-red-400"
        />
      </span>
    ) : null}
    <IconButton
      label={paused ? "Resume" : "Pause"}
      onClick={paused ? onResume : onPause}
      shortcut={pauseShortcut}
    >
      {paused ? <Play /> : <Pause />}
    </IconButton>
    <IconButton label="Restart" onClick={() => onAsk("restart")} tone="muted">
      <RotateCcw />
    </IconButton>
    <IconButton
      label="Discard"
      onClick={() => onAsk("discard")}
      shortcut={discardShortcut}
      tone="danger"
    >
      <Trash2 />
    </IconButton>
  </>
);

/**
 * Recording controls in the toolbar. Discard and Restart ask first, inside
 * the pill: a dialog would not fit the small HUD window. No click sounds,
 * the microphone is recording.
 */
export const LiveBar = ({
  phase,
  elapsedMs,
  microphone,
  droppingFrames,
  actionError,
  askDiscard,
  discardShortcut,
  pauseShortcut,
  stopShortcut,
  onPause,
  onResume,
  onStop,
  onRestart,
  onDiscard,
  onKeep,
}: LiveBarProps) => {
  const [asked, setAsked] = useState<Confirming | null>(null);
  const confirming = askDiscard ? "discard" : asked;
  const paused = phase === "paused";
  const finishing = phase === "finishing";
  const asking = confirming !== null && !finishing;

  return (
    <Pill className="pl-2.5" label="Recording controls">
      <div className="flex items-center gap-2.5 pr-1.5">
        <OnAirLight phase={phase} />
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

      {asking ? (
        <ConfirmTake
          confirming={confirming}
          onConfirm={() => {
            setAsked(null);
            if (confirming === "discard") {
              onDiscard();
            } else {
              onRestart();
            }
          }}
          onKeep={() => {
            setAsked(null);
            if (askDiscard) {
              onKeep();
            }
          }}
        />
      ) : null}

      {asking || finishing ? null : (
        <LiveControls
          actionError={actionError}
          discardShortcut={discardShortcut}
          droppingFrames={droppingFrames}
          microphone={microphone}
          onAsk={setAsked}
          onPause={onPause}
          onResume={onResume}
          paused={paused}
          pauseShortcut={pauseShortcut}
        />
      )}

      <Divider />
      <button
        aria-label="Stop recording and open it in the editor"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-[0_0_0_4px_rgb(239_68_68/0.18)] outline-none transition-colors duration-100 hover:bg-red-700 focus-visible:shadow-[0_0_0_4px_rgb(239_68_68/0.4)] disabled:bg-red-600/50"
        disabled={finishing}
        onClick={onStop}
        title={withShortcut("Stop and open in the editor", stopShortcut)}
        type="button"
      >
        {finishing ? (
          <Loader2 aria-hidden="true" className="size-[18px] animate-spin" />
        ) : (
          <span
            aria-hidden="true"
            className="size-3.5 rounded-[3px] bg-white"
          />
        )}
      </button>
    </Pill>
  );
};
