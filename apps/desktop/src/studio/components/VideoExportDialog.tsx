import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Progress, ProgressLabel, ProgressValue } from "@repo/ui/progress";
import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "@yusufceng1z/ding-react";
import { CircleCheck, FolderOpen, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ExportWatermarkNote } from "@/components/export-watermark-note";
import { messageOf } from "@/lib/error-message";
import { clearExportFailure } from "@/lib/export-failure";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import { useRunningJob } from "@/lib/updates/running-jobs";
import { cn } from "@/lib/utils";
import { useWatermarkRequired } from "@/lib/watermark-entitlement";
import { useLicenseStore } from "@/stores/use-license-store";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import "@/studio/lib/caption-font-faces";
import { createDialogGuard } from "@/studio/lib/dialog-guard";
import {
  ExportCancelledError,
  type ExportProgressInfo,
} from "@/studio/lib/export";
import {
  DEFAULT_EXPORT_CHOICES,
  EXPORT_FORMATS,
  EXPORT_FPS,
  EXPORT_HEIGHTS,
  type ExportChoices,
  exportFileName,
  FORMAT_LABELS,
  heightLabel,
  isFpsAllowed,
  isHeightAllowed,
  pickExportPath,
  progressLabel,
  progressPercent,
  withFormat,
} from "@/studio/lib/export-dialog-model";
import type { ExportFps, ExportHeight } from "@/studio/lib/export-plan";
import { withoutMissingTracks } from "@/studio/lib/missing-tracks";
import type { ExportFormat } from "@/studio/lib/native";
import {
  useStudioUiStore,
  type VideoExportRequest,
} from "@/studio/stores/studio-ui-store";

interface VideoExportDialogProps {
  request: VideoExportRequest;
  onClose: () => void;
}

type Phase =
  | { kind: "choose" }
  | { kind: "running"; progress: ExportProgressInfo | null }
  | { kind: "done"; outputPath: string }
  | { kind: "failed"; message: string };

const QUALITY_OPTIONS = [
  { value: "standard", label: "Standard" },
  { value: "high", label: "High" },
] as const;

/** Runs the export with the project's cursor track; resolves with the plan. */
const runExport = async (
  request: VideoExportRequest,
  choices: ExportChoices,
  outputPath: string,
  watermark: boolean,
  onProgress: (progress: ExportProgressInfo) => void,
  signal: AbortSignal
): Promise<void> => {
  const [{ exportProject }, storage] = await Promise.all([
    import("@/studio/lib/export"),
    import("@/studio/lib/project-storage"),
  ]);
  const cursorTrack = await storage
    .loadCursorTrack(request.projectDir, request.project)
    .catch(() => null);
  // The editor opens without a camera or sound file that is gone, so the
  // export does too.
  const project = await withoutMissingTracks(request.project, (fileName) =>
    storage.mediaExists(request.projectDir, fileName)
  );
  await exportProject({
    project,
    projectDir: request.projectDir,
    cursorTrack,
    settings: { ...choices, outputPath },
    watermark,
    onProgress,
    signal,
  });
};

/**
 * The video export: format, size, frame rate and quality, then a save
 * dialog, progress with cancel, and "Show in folder" at the end.
 */
export const VideoExportDialog = ({
  request,
  onClose,
}: VideoExportDialogProps) => {
  const [choices, setChoices] = useState<ExportChoices>(DEFAULT_EXPORT_CHOICES);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const abortRef = useRef<AbortController | null>(null);
  // One save dialog at a time: a double click on Export opens one.
  const [claimSaveDialog] = useState(createDialogGuard);
  // Free exports carry the "Made with Backstage" badge; a license removes it
  const watermark = useWatermarkRequired();

  // Close this dialog for license activation, then reopen the same export
  const removeWatermark = (): void => {
    onClose();
    useLicenseStore
      .getState()
      .openLicenseGate(() => useStudioUiStore.getState().openExport(request));
  };

  // Closing the app view (or the tab) while exporting cancels the job.
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  const running = phase.kind === "running";
  useRunningJob(running, "A video export");

  const start = async (): Promise<void> => {
    const closeSaveDialog = claimSaveDialog();
    if (!closeSaveDialog) {
      return;
    }
    clearExportFailure();
    sounds.click();
    let outputPath: string | null;
    try {
      outputPath = await pickExportPath(
        exportFileName(request.project.name, choices.format),
        choices.format,
        (defaultPath) =>
          save({
            title: "Export video",
            defaultPath,
            filters: [
              {
                name: FORMAT_LABELS[choices.format],
                extensions: [choices.format],
              },
            ],
          })
      );
    } catch (error) {
      logger.error({ err: error }, "[Studio] Export save dialog failed");
      sounds.error();
      setPhase({
        kind: "failed",
        message: `The save dialog could not open. ${messageOf(error)}`,
      });
      return;
    } finally {
      closeSaveDialog();
    }
    if (!outputPath) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase({ kind: "running", progress: null });
    try {
      await runExport(
        request,
        choices,
        outputPath,
        watermark,
        (progress) => setPhase({ kind: "running", progress }),
        controller.signal
      );
      sounds.success();
      setPhase({ kind: "done", outputPath });
    } catch (error) {
      if (error instanceof ExportCancelledError) {
        toast.info("Export cancelled");
        setPhase({ kind: "choose" });
        return;
      }
      logger.error({ err: error }, "[Studio] Export failed");
      sounds.error();
      setPhase({ kind: "failed", message: messageOf(error) });
    } finally {
      abortRef.current = null;
    }
  };

  const cancel = (): void => {
    abortRef.current?.abort();
  };

  const showInFolder = async (outputPath: string): Promise<void> => {
    sounds.click();
    try {
      const { revealExport } = await import("@/studio/lib/native");
      await revealExport(outputPath);
    } catch (error) {
      toast.error("The folder could not be opened", {
        description: `${messageOf(error)} The file is at ${outputPath}`,
      });
    }
  };

  const handleOpenChange = (open: boolean): void => {
    if (open) {
      return;
    }
    // A running export is cancelled with its own button, never by Escape.
    if (running) {
      return;
    }
    onClose();
  };

  const heightOptions = EXPORT_HEIGHTS.filter((height) =>
    isHeightAllowed(choices.format, height)
  ).map((height) => ({ value: String(height), label: heightLabel(height) }));
  const fpsOptions = EXPORT_FPS.filter((fps) =>
    isFpsAllowed(choices.format, fps)
  ).map((fps) => ({ value: String(fps), label: `${fps} fps` }));
  const formatOptions = EXPORT_FORMATS.map((format) => ({
    value: format,
    label: FORMAT_LABELS[format],
  }));

  let body = (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <SegmentedField
        label="Format"
        onChange={(value) =>
          setChoices((current) => withFormat(current, value as ExportFormat))
        }
        options={formatOptions}
        value={choices.format}
      />
      <SegmentedField
        label="Quality"
        onChange={(value) =>
          setChoices((current) => ({ ...current, quality: value }))
        }
        options={QUALITY_OPTIONS}
        value={choices.quality}
      />
      <SegmentedField
        label="Resolution"
        onChange={(value) =>
          setChoices((current) => ({
            ...current,
            height: Number(value) as ExportHeight,
          }))
        }
        options={heightOptions}
        value={String(choices.height)}
      />
      <SegmentedField
        label="Frame rate"
        onChange={(value) =>
          setChoices((current) => ({
            ...current,
            fps: Number(value) as ExportFps,
          }))
        }
        options={fpsOptions}
        value={String(choices.fps)}
      />
      {choices.format === "gif" ? (
        <p className="text-muted-foreground text-xs sm:col-span-2">
          GIFs are made at up to 720p and 30 fps, without sound.
        </p>
      ) : null}
      {watermark ? (
        <ExportWatermarkNote
          className="sm:col-span-2"
          onRemove={removeWatermark}
        />
      ) : null}
    </div>
  );

  if (phase.kind === "running") {
    const percent = progressPercent(phase.progress);
    body = (
      <Progress value={percent}>
        <ProgressLabel>{progressLabel(phase.progress)}</ProgressLabel>
        <ProgressValue>{() => `${percent}%`}</ProgressValue>
      </Progress>
    );
  } else if (phase.kind === "done") {
    body = (
      <div className="flex items-start gap-3 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
        <CircleCheck
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
        />
        <p className="min-w-0 break-all">{phase.outputPath}</p>
      </div>
    );
  } else if (phase.kind === "failed") {
    body = (
      <div
        className="flex items-start gap-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm"
        role="alert"
      >
        <TriangleAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
        <p className="min-w-0 whitespace-pre-line">{phase.message}</p>
      </div>
    );
  }

  let title = "Export video";
  let description = `Render "${request.project.name}" to a video file.`;
  if (phase.kind === "running") {
    description = "Keep Backstage open until the export is done.";
  } else if (phase.kind === "done") {
    title = "Export finished";
    description = "Your video is ready.";
  } else if (phase.kind === "failed") {
    title = "The export failed";
    description = "Change a setting or try again.";
  }

  return (
    <Credenza onOpenChange={handleOpenChange} open>
      <CredenzaContent
        className={cn("gap-5 sm:max-w-lg", STUDIO_ACCENT)}
        drawerClassName={STUDIO_ACCENT}
        showCloseButton={!running}
      >
        <CredenzaHeader>
          <CredenzaTitle>{title}</CredenzaTitle>
          <CredenzaDescription>{description}</CredenzaDescription>
        </CredenzaHeader>
        {body}
        <CredenzaFooter>
          {phase.kind === "choose" ? (
            <>
              <Button onClick={onClose} variant="ghost">
                Cancel
              </Button>
              <Button
                onClick={() => {
                  start().catch(() => undefined);
                }}
              >
                Export
              </Button>
            </>
          ) : null}
          {phase.kind === "running" ? (
            <Button onClick={cancel} variant="outline">
              Cancel export
            </Button>
          ) : null}
          {phase.kind === "done" ? (
            <>
              <Button
                onClick={() => {
                  showInFolder(phase.outputPath).catch(() => undefined);
                }}
                variant="outline"
              >
                <FolderOpen />
                Show in folder
              </Button>
              <Button onClick={onClose}>Done</Button>
            </>
          ) : null}
          {phase.kind === "failed" ? (
            <>
              <Button onClick={onClose} variant="ghost">
                Close
              </Button>
              <Button onClick={() => setPhase({ kind: "choose" })}>
                Try again
              </Button>
            </>
          ) : null}
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
};
