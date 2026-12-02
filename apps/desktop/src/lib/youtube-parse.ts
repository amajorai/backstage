// Parsing shared by the YouTube Data API clients (lib/youtube-api.ts and
// lib/youtube-my-channel-api.ts).

export interface RawThumbnails {
  maxres?: { url: string };
  high?: { url: string };
  medium?: { url: string };
}

/** The largest thumbnail the API sent, or "" when it sent none. */
export function bestThumbnail(thumbnails: RawThumbnails | undefined): string {
  return (
    thumbnails?.maxres?.url ??
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    ""
  );
}

// ISO 8601 durations as YouTube writes them: PT4M33S, PT1H2M10S, P1DT2H3M,
// P0D (a live stream that has not ended).
const ISO_DURATION =
  /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

/** An ISO 8601 duration in whole seconds; 0 when it cannot be read. */
export function parseIsoDuration(iso: string): number {
  const match = ISO_DURATION.exec(iso.trim());
  if (!match) {
    return 0;
  }
  const [, days, hours, minutes, seconds] = match;
  return Math.floor(
    Number(days ?? 0) * 86_400 +
      Number(hours ?? 0) * 3600 +
      Number(minutes ?? 0) * 60 +
      Number(seconds ?? 0)
  );
}
