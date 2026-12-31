// Pure rules of the video export dialog: which choices exist for a format,
// the suggested file name, and the progress line. No DOM, no Tauri, so they
// are unit-tested (`__tests__/export-dialog-model.test.ts`).

import { avoidReservedName } from "@/lib/export-file-name";
import type { ExportProgressInfo } from "@/studio/lib/export";
import type {
  ExportFps,
  ExportHeight,
  ExportQuality,
} from "@/studio/lib/export-plan";
import type { ExportFormat } from "@/studio/lib/native";

export interface ExportChoices {
  format: ExportFormat;
  height: ExportHeight;
  fps: ExportFps;
  quality: ExportQuality;
}

export const EXPORT_FORMATS: readonly ExportFormat[] = ["mp4", "webm", "gif"];
export const EXPORT_HEIGHTS: readonly ExportHeight[] = [720, 1080, 1440, 2160];
export const EXPORT_FPS: readonly ExportFps[] = [30, 60];

/** What `planExport` caps a GIF at; bigger choices are not offered. */
export const GIF_MAX_HEIGHT: ExportHeight = 720;
export const GIF_MAX_FPS: ExportFps = 30;

export const DEFAULT_EXPORT_CHOICES: ExportChoices = {
  format: "mp4",
  height: 1080,
  fps: 30,
  quality: "standard",
};

export const FORMAT_LABELS: Record<ExportFormat, string> = {
  mp4: "MP4",
  webm: "WebM",
  gif: "GIF",
};

export const heightLabel = (height: ExportHeight): string =>
  height === 2160 ? "4K" : `${height}p`;

export const isHeightAllowed = (
  format: ExportFormat,
  height: ExportHeight
): boolean => format !== "gif" || height <= GIF_MAX_HEIGHT;

export const isFpsAllowed = (format: ExportFormat, fps: ExportFps): boolean =>
  format !== "gif" || fps <= GIF_MAX_FPS;

/**
 * The choices after a format change: a GIF never keeps a size or frame rate
 * it cannot have, so what the dialog shows is what the file gets.
 */
export const withFormat = (
  choices: ExportChoices,
  format: ExportFormat
): ExportChoices => ({
  ...choices,
  format,
  height: isHeightAllowed(format, choices.height)
    ? choices.height
    : GIF_MAX_HEIGHT,
  fps: isFpsAllowed(format, choices.fps) ? choices.fps : GIF_MAX_FPS,
});

// Characters Windows, macOS or Linux refuse in a file name.
const UNSAFE_FILE_CHARS = /[<>:"/\\|?*]/g;
const WHITESPACE_RUN = /\s+/g;
const TRAILING_DOTS = /[. ]+$/;
const MAX_NAME_LENGTH = 120;
/** The first half of an emoji that the length limit cut in two. */
const HALF_EMOJI = /[\uD800-\uDBFF]$/;

/** "My demo" and mp4 give "My demo.mp4"; an empty or unsafe name gives "Recording.mp4". */
export const exportFileName = (
  projectName: string,
  format: ExportFormat
): string => {
  let base = "";
  for (const char of projectName) {
    // Control characters are dropped like the reserved ones.
    if (char.charCodeAt(0) >= 32) {
      base += char;
    }
  }
  base = base
    .replace(UNSAFE_FILE_CHARS, " ")
    .replace(WHITESPACE_RUN, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .replace(HALF_EMOJI, "")
    .replace(TRAILING_DOTS, "");
  return `${avoidReservedName(base) || "Recording"}.${format}`;
};

/** Makes sure a picked path ends in the format's extension. */
export const withExtension = (path: string, format: ExportFormat): string =>
  path.toLowerCase().endsWith(`.${format}`) ? path : `${path}.${format}`;

/**
 * The path for the export, or null when the user closed the dialog. A name
 * without the extension opens the dialog again with the full name, so the
 * system asks before it replaces a file of that name.
 */
export const pickExportPath = async (
  suggested: string,
  format: ExportFormat,
  openDialog: (defaultPath: string) => Promise<string | null>
): Promise<string | null> => {
  let wanted = suggested;
  for (;;) {
    const picked = await openDialog(wanted);
    if (!picked) {
      return null;
    }
    wanted = withExtension(picked, format);
    if (wanted === picked) {
      return picked;
    }
  }
};

/** Whole percent of the render, 0 to 100. */
export const progressPercent = (
  progress: ExportProgressInfo | null
): number => {
  if (!progress || progress.totalFrames <= 0) {
    return 0;
  }
  if (progress.stage === "finishing") {
    return 100;
  }
  const ratio = progress.frame / progress.totalFrames;
  return Math.max(0, Math.min(100, Math.floor(ratio * 100)));
};

export const progressLabel = (progress: ExportProgressInfo | null): string => {
  if (!progress || progress.stage === "preparing") {
    return "Preparing the export";
  }
  if (progress.stage === "finishing") {
    return "Finishing the file";
  }
  return `Rendering frame ${progress.frame} of ${progress.totalFrames}`;
};
