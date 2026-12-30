import type { VideoExportOptions } from "@/lib/video-encoder";

/** The nearest size at or below, that H.264 with yuv420p accepts. */
const evenSide = (side: number): number =>
  Math.max(2, Math.floor(side / 2) * 2);

/** The ffmpeg arguments that turn the numbered frames into an MP4. */
export const mp4Args = (
  input: string,
  output: string,
  options: VideoExportOptions & { fps: number }
): string[] => [
  "-framerate",
  String(options.fps),
  "-i",
  input,
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-b:v",
  options.bitrate ?? "2M",
  // An odd width or height makes libx264 stop before the first frame
  "-s",
  `${evenSide(options.width)}x${evenSide(options.height)}`,
  output,
];
