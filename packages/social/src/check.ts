import { countBytes, countText } from "./count";
import { NETWORK_NAMES, type Network, type NetworkLimits } from "./networks";

/** The picture or video of a post, as measured from the file itself. */
export interface MediaFacts {
  bytes: number;
  height: number | null;
  kind: "image" | "video";
  seconds: number | null;
  width: number | null;
}

export interface TargetCheck {
  alt: string;
  limits: NetworkLimits;
  media: MediaFacts | null;
  network: Network;
  text: string;
}

const digits = new Intl.NumberFormat("en-GB");

/** A size the way people read it: 2 MB, 1.4 MB, 75 KB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1_000_000) {
    return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  }
  return `${Math.round(bytes / 100_000) / 10} MB`;
}

/** A length the way people read it: 45 seconds, 3 minutes. */
export function formatSeconds(seconds: number): string {
  if (seconds < 120 || seconds % 60 !== 0) {
    return `${Math.ceil(seconds)} seconds`;
  }
  return `${seconds / 60} minutes`;
}

function textProblems({ limits, media, network, text }: TargetCheck): string[] {
  const name = NETWORK_NAMES[network];
  if (!(text.trim() || media)) {
    return [`Write something for ${name}, or add a picture or a video.`];
  }
  const length = countText(network, text);
  if (length > limits.characters) {
    return [
      `${name} takes ${digits.format(limits.characters)} characters. This caption has ${digits.format(length)}.`,
    ];
  }
  if (limits.textBytes && countBytes(text) > limits.textBytes) {
    return [`This caption is too long for ${name}. Use fewer emoji.`];
  }
  return [];
}

function imageProblems(
  name: string,
  limits: NetworkLimits,
  media: MediaFacts
): string[] {
  if (limits.imageBytes && media.bytes > limits.imageBytes) {
    return [
      `${name} takes pictures up to ${formatBytes(limits.imageBytes)}. This one is ${formatBytes(media.bytes)}.`,
    ];
  }
  const pixels = (media.width ?? 0) * (media.height ?? 0);
  if (limits.imagePixels && pixels > limits.imagePixels) {
    return [`This picture has too many pixels for ${name}. Make it smaller.`];
  }
  return [];
}

function videoProblems(
  name: string,
  limits: NetworkLimits,
  media: MediaFacts
): string[] {
  const problems: string[] = [];
  if (media.bytes > limits.videoBytes) {
    problems.push(
      `${name} takes videos up to ${formatBytes(limits.videoBytes)}. This one is ${formatBytes(media.bytes)}.`
    );
  }
  if (limits.videoMinBytes && media.bytes < limits.videoMinBytes) {
    problems.push(`This video file is too small for ${name}.`);
  }
  const { seconds } = media;
  if (seconds === null) {
    return problems;
  }
  if (limits.videoSeconds && seconds > limits.videoSeconds) {
    problems.push(
      `${name} takes videos up to ${formatSeconds(limits.videoSeconds)}. This one is ${formatSeconds(seconds)}.`
    );
  }
  if (limits.videoMinSeconds && seconds < limits.videoMinSeconds) {
    problems.push(
      `${name} needs a video of ${formatSeconds(limits.videoMinSeconds)} or more.`
    );
  }
  return problems;
}

/**
 * Everything that would make the network refuse this post. The composer shows
 * it while you write and the server checks it again before it schedules.
 */
export function targetProblems(check: TargetCheck): string[] {
  const { alt, limits, media, network } = check;
  const name = NETWORK_NAMES[network];
  const problems = textProblems(check);
  if (!media) {
    return problems;
  }
  problems.push(
    ...(media.kind === "image"
      ? imageProblems(name, limits, media)
      : videoProblems(name, limits, media))
  );
  if (alt.length > limits.altCharacters) {
    problems.push(
      `${name} takes descriptions up to ${digits.format(limits.altCharacters)} characters.`
    );
  }
  return problems;
}
