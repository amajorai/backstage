// SRT and WebVTT files from caption cues (output time). Pure: unit-tested.

import type { CaptionCue } from "./captions";

/** What a subtitle file needs of a caption line (word timings are not used). */
export type SubtitleCue = Pick<CaptionCue, "text" | "start" | "end">;

const pad = (value: number, length: number): string =>
  String(value).padStart(length, "0");

/**
 * `HH:MM:SS<sep>mmm`. Rounds to whole milliseconds first, so 59.9996 s
 * becomes 00:01:00.000 and never 00:00:59.1000. Hours are not capped.
 */
export const formatTimestamp = (ms: number, separator: "," | "."): string => {
  const total = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${separator}${pad(millis, 3)}`;
};

/**
 * One line of cue text that cannot break the file: line breaks and runs of
 * spaces become one space, and an arrow (`-->`), which would read as a
 * timing line, loses its `>`.
 */
const cleanText = (text: string): string => {
  let line = text.replace(/\s+/g, " ");
  // Again until none is left: taking one `>` out of `--->>` leaves an arrow.
  while (line.includes("-->")) {
    line = line.replaceAll("-->", "--");
  }
  return line.trim();
};

/** WebVTT cue text: `&`, `<` and `>` are markup there. */
const escapeVtt = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const printable = (cues: readonly SubtitleCue[]): SubtitleCue[] =>
  cues.filter((cue) => cue.end > cue.start && cleanText(cue.text) !== "");

/** SubRip (`.srt`): numbered cues, comma before the milliseconds, LF line ends. */
export const formatSrt = (cues: readonly SubtitleCue[]): string =>
  printable(cues)
    .map(
      (cue, index) =>
        `${index + 1}\n${formatTimestamp(cue.start, ",")} --> ${formatTimestamp(cue.end, ",")}\n${cleanText(cue.text)}\n`
    )
    .join("\n");

/** WebVTT (`.vtt`): header, dot before the milliseconds, escaped text. */
export const formatVtt = (cues: readonly SubtitleCue[]): string => {
  const body = printable(cues)
    .map(
      (cue) =>
        `${formatTimestamp(cue.start, ".")} --> ${formatTimestamp(cue.end, ".")}\n${escapeVtt(cleanText(cue.text))}\n`
    )
    .join("\n");
  return body ? `WEBVTT\n\n${body}` : "WEBVTT\n";
};
