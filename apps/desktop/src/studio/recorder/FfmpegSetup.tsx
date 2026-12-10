// biome-ignore-all lint/style/useFilenamingConvention: the studio components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { Button } from "@repo/ui/button";
import {
  Download,
  FolderOpen,
  Loader2,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import {
  type FfmpegProgress,
  type FfmpegStatus,
  ffmpegChooseCustom,
  ffmpegInstall,
  ffmpegStatus,
  onFfmpegProgress,
} from "@/studio/lib/native";

interface FfmpegSetupProps {
  status: FfmpegStatus;
  onStatusChange: (status: FfmpegStatus) => void;
}

/** Approximate size of the pinned ffmpeg + ffprobe download. */
const DOWNLOAD_SIZE_LABEL = "about 60 MB";
/** While another window downloads, ask Rust how it is going this often. */
const STATUS_POLL_MS = 1000;

const STAGE_LABELS: Record<FfmpegProgress["stage"], string> = {
  download: "Downloading",
  verify: "Checking the fingerprint",
  extract: "Unpacking",
};

const formatMegabytes = (bytes: number): string =>
  `${(bytes / 1_000_000).toFixed(1)} MB`;

const progressFraction = (progress: FfmpegProgress | null): number | null => {
  if (!progress?.totalBytes) {
    return null;
  }
  return Math.min(1, progress.downloadedBytes / progress.totalBytes);
};

/**
 * First-use screen: the recorder needs ffmpeg. Says what is downloaded, from
 * where and why, and offers to use an ffmpeg the user already has.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one setup panel with its install, pick and poll states; splitting it is not part of this fix
export const FfmpegSetup = ({ status, onStatusChange }: FfmpegSetupProps) => {
  const [progress, setProgress] = useState<FfmpegProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(status.message ?? null);
  const downloading = busy || status.state === "downloading";

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    onFfmpegProgress((next) => setProgress(next))
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // A download started elsewhere (another window, an agent): follow it.
  useEffect(() => {
    if (status.state !== "downloading" || busy) {
      return;
    }
    const timer = setInterval(() => {
      ffmpegStatus()
        .then((next) => {
          if (next.state !== "downloading") {
            onStatusChange(next);
          }
        })
        .catch(() => undefined);
    }, STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [status.state, busy, onStatusChange]);

  const install = async (): Promise<void> => {
    playClick();
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      const next = await ffmpegInstall();
      if (next.state === "ready") {
        playSuccess();
      } else {
        setError(next.message ?? "ffmpeg could not be installed.");
      }
      onStatusChange(next);
    } catch (installError) {
      logger.error({ err: installError }, "[Recorder] ffmpeg install failed");
      playError();
      setError(`The download did not finish. ${messageOf(installError)}`);
    } finally {
      setBusy(false);
    }
  };

  const chooseCustom = async (): Promise<void> => {
    playClick();
    setError(null);
    try {
      const next = await ffmpegChooseCustom();
      if (!next) {
        return;
      }
      if (next.state !== "ready") {
        setError(next.message ?? "This file is not a working ffmpeg.");
      }
      onStatusChange(next);
    } catch (customError) {
      setError(`This ffmpeg cannot be used. ${messageOf(customError)}`);
    }
  };

  if (status.state === "unsupported") {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <TriangleAlert aria-hidden="true" className="size-6" />
        </span>
        <h3 className="font-semibold text-base">
          Recording is not available here
        </h3>
        <p className="max-w-md text-muted-foreground text-sm">
          {status.message ?? "There is no ffmpeg build for this system yet."}
        </p>
        <Button onClick={chooseCustom} size="sm" variant="outline">
          <FolderOpen />
          Use my own ffmpeg
        </Button>
        {error ? (
          <p className="text-destructive text-xs" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const fraction = progressFraction(progress);
  return (
    <div className="flex flex-col items-center gap-4 px-8 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Download aria-hidden="true" className="size-6" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h3 className="font-semibold text-base">
          One download before your first recording
        </h3>
        <p className="max-w-md text-muted-foreground text-sm leading-relaxed">
          Backstage records and converts video with ffmpeg, a free and open
          source tool. It is downloaded once ({DOWNLOAD_SIZE_LABEL}) from its
          public release on GitHub and kept in the app's data folder.
        </p>
      </div>
      <p className="flex max-w-md items-start gap-2 rounded-2xl bg-muted/60 px-4 py-3 text-left text-muted-foreground text-xs leading-relaxed">
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-emerald-500"
        />
        Each file is checked against a fingerprint built into Backstage before
        it runs. Nothing about you or your screen is sent anywhere.
      </p>

      {downloading ? (
        <div className="flex w-full max-w-sm flex-col gap-2">
          <div
            aria-label="ffmpeg download"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={
              fraction === null ? undefined : Math.round(fraction * 100)
            }
            className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
          >
            <div
              className={
                fraction === null
                  ? "absolute inset-y-0 left-0 w-1/3 animate-pulse rounded-full bg-primary"
                  : "absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-200"
              }
              style={
                fraction === null ? undefined : { width: `${fraction * 100}%` }
              }
            />
          </div>
          <p className="flex items-center justify-center gap-1.5 text-muted-foreground text-xs tabular-nums">
            <Loader2 aria-hidden="true" className="size-3 animate-spin" />
            {progress ? STAGE_LABELS[progress.stage] : "Starting the download"}
            {progress?.stage === "download"
              ? ` ${formatMegabytes(progress.downloadedBytes)}${progress.totalBytes ? ` of ${formatMegabytes(progress.totalBytes)}` : ""}`
              : null}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={install}>
            <Download />
            Download ffmpeg
          </Button>
          <Button onClick={chooseCustom} variant="ghost">
            <FolderOpen />
            Use my own ffmpeg
          </Button>
        </div>
      )}
      {error ? (
        <p className="max-w-md text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
