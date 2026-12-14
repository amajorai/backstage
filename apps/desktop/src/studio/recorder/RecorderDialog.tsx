import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Circle, Loader2, TriangleAlert } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { CaptureGate, captureBlocked } from "@/studio/recorder/CaptureGate";
import { CountdownView } from "@/studio/recorder/CountdownView";
import { FfmpegSetup } from "@/studio/recorder/FfmpegSetup";
import { RecorderSetup } from "@/studio/recorder/RecorderSetup";
import { useRecorderReadiness } from "@/studio/recorder/use-recorder-readiness";
import { recorderStore, useRecorder } from "@/studio/stores/recorder-store";
import type { StudioProject } from "@/studio/types";

export interface RecorderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Called once per finished recording with the new project, also when the
   * recording was stopped from the recording bar after this dialog closed.
   * Keep the dialog MOUNTED (toggle `open`) so it can report.
   */
  onRecorded: (
    projectId: string,
    projectDir: string,
    project: StudioProject
  ) => void;
}

/** Elements where Enter already means something else. */
const ENTER_OWNERS = new Set(["BUTTON", "SELECT", "TEXTAREA", "A"]);

const isEnterOwner = (element: EventTarget | null): boolean =>
  element instanceof HTMLElement &&
  (ENTER_OWNERS.has(element.tagName) || element.isContentEditable);

interface CenteredProps {
  children: ReactNode;
}

const Centered = ({ children }: CenteredProps) => (
  <div className="flex flex-col items-center gap-3 px-8 py-12 text-center">
    {children}
  </div>
);

/**
 * The record dialog: ffmpeg and capture gates, then the setup surface, then
 * the countdown. It closes itself when recording begins; the recording bar
 * takes over from there.
 */
export const RecorderDialog = ({
  open,
  onOpenChange,
  onRecorded,
}: RecorderDialogProps) => {
  const phase = useRecorder((state) => state.phase);
  const countdownRemaining = useRecorder((state) => state.countdownRemaining);
  const readiness = useRecorderReadiness(open);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  // Every finished recording, for the whole life of the dialog.
  useEffect(
    () =>
      recorderStore.getState().onRecorded((output) => {
        onRecordedRef.current(
          output.projectId,
          output.projectDir,
          output.project
        );
      }),
    []
  );

  // Open: listen to Rust and open the chosen devices. Close: release them
  // (the store keeps them only when a recording took them over).
  useEffect(() => {
    if (!open) {
      return;
    }
    const store = recorderStore.getState();
    store.connect().catch((error: unknown) => {
      logger.warn({ err: error }, "[Recorder] status events unavailable");
    });
    store.openSetup();
    return () => {
      recorderStore.getState().closeSetup();
    };
  }, [open]);

  // Recording began: hand over to the recording bar.
  useEffect(() => {
    if (open && phase === "recording") {
      onOpenChangeRef.current(false);
    }
  }, [open, phase]);

  const ready =
    readiness.ffmpeg?.state === "ready" &&
    readiness.capabilities !== null &&
    !captureBlocked(readiness.capabilities);

  const start = (): void => {
    recorderStore
      .getState()
      .start()
      .catch((error: unknown) => {
        logger.error({ err: error }, "[Recorder] start failed");
      });
  };

  const handleOpenChange = (next: boolean): void => {
    if (next) {
      onOpenChange(true);
      return;
    }
    // Escape during the countdown cancels it and keeps the dialog.
    if (phase === "countdown") {
      recorderStore
        .getState()
        .cancelCountdown()
        .catch(() => undefined);
      return;
    }
    onOpenChange(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const plainEnter =
      event.key === "Enter" &&
      !event.repeat &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey;
    if (!plainEnter || isEnterOwner(event.target)) {
      return;
    }
    const state = recorderStore.getState();
    if (ready && state.phase === "setup" && state.target) {
      event.preventDefault();
      start();
    }
  };

  let body: ReactNode;
  if (readiness.error) {
    body = (
      <Centered>
        <TriangleAlert aria-hidden="true" className="size-6 text-destructive" />
        <p className="max-w-md text-sm">{readiness.error}</p>
        <Button onClick={readiness.recheck} size="sm" variant="outline">
          Try again
        </Button>
      </Centered>
    );
  } else if (
    readiness.loading ||
    !readiness.ffmpeg ||
    !readiness.capabilities
  ) {
    body = (
      <Centered>
        <Loader2
          aria-hidden="true"
          className="size-6 animate-spin text-muted-foreground"
        />
        <p className="text-muted-foreground text-sm">
          Getting the recorder ready
        </p>
      </Centered>
    );
  } else if (readiness.ffmpeg.state !== "ready") {
    body = (
      <FfmpegSetup
        onStatusChange={readiness.setFfmpeg}
        status={readiness.ffmpeg}
      />
    );
  } else if (captureBlocked(readiness.capabilities)) {
    body = (
      <CaptureGate
        capabilities={readiness.capabilities}
        checking={readiness.checking}
        onRecheck={readiness.recheck}
      />
    );
  } else if (phase === "countdown") {
    body = (
      <CountdownView
        onCancel={() => {
          recorderStore
            .getState()
            .cancelCountdown()
            .catch(() => undefined);
        }}
        remaining={countdownRemaining}
      />
    );
  } else if (
    phase === "recording" ||
    phase === "paused" ||
    phase === "finishing"
  ) {
    body = (
      <Centered>
        <Circle
          aria-hidden="true"
          className="size-5 fill-destructive text-destructive"
        />
        <p className="max-w-sm text-sm">
          {phase === "finishing"
            ? "The last recording is being saved. You can start a new one in a moment."
            : "A recording is running. Stop it from the recording bar first."}
        </p>
      </Centered>
    );
  } else {
    body = (
      <RecorderSetup capabilities={readiness.capabilities} onStart={start} />
    );
  }

  const showSetupChrome = phase !== "countdown";

  return (
    <Credenza onOpenChange={handleOpenChange} open={open}>
      <CredenzaContent
        className={cn(
          "gap-5 overflow-hidden px-0 pt-6 pb-0 sm:max-w-3xl",
          STUDIO_ACCENT
        )}
        drawerClassName={STUDIO_ACCENT}
        onKeyDown={handleKeyDown}
        showCloseButton={showSetupChrome}
      >
        <CredenzaHeader className="not-in-drawer:px-6">
          <CredenzaTitle>
            {phase === "countdown" ? "Get ready" : "New recording"}
          </CredenzaTitle>
          <CredenzaDescription>
            {phase === "countdown"
              ? "Press Escape to cancel."
              : "Choose what to record, then press Start."}
          </CredenzaDescription>
        </CredenzaHeader>
        <div className="min-h-0 in-drawer:-mx-4">{body}</div>
      </CredenzaContent>
    </Credenza>
  );
};
