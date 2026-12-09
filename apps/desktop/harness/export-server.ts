// Dev stand-in for the Rust export pipe (`studio_export_*`): the harness page
// posts the encoded video here and a real ffmpeg muxes it with the audio edit
// list, so `studio/lib/export.ts` can be checked end to end in a browser.
// Paths the page sends are harness URLs ("/demo/mic.m4a"); they are mapped
// into HARNESS_PUBLIC. Output goes to HARNESS_OUT, never to the path asked for.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { Plugin } from "vite";

interface AudioSegment {
  path: string;
  mediaStartMs: number;
  mediaEndMs: number;
  outputStartMs: number;
  speed: number;
  gain: number;
  fadeInMs?: number;
  fadeOutMs?: number;
}

interface ExportOptions {
  outputPath: string;
  format: "mp4" | "webm" | "gif";
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  videoInput: "h264" | "mjpeg";
  videoBitrate: number;
  audio: AudioSegment[];
}

interface Job {
  process: ChildProcessWithoutNullStreams;
  output: string;
  stderr: string;
  bytes: number;
  writes: number;
  exit: Promise<number>;
}

const readBody = (request: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });

const atempoChain = (speed: number): string[] => {
  const parts: string[] = [];
  let rest = speed;
  while (rest > 2) {
    parts.push("atempo=2");
    rest /= 2;
  }
  while (rest < 0.5) {
    parts.push("atempo=0.5");
    rest /= 0.5;
  }
  if (Math.abs(rest - 1) > 0.0001) {
    parts.push(`atempo=${rest.toFixed(4)}`);
  }
  return parts;
};

/** `afade` filters of a piece, on the output clock (after `atempo`), like Rust. */
const fadeFilters = (segment: AudioSegment): string[] => {
  const length =
    (segment.mediaEndMs - segment.mediaStartMs) / segment.speed / 1000;
  const filters: string[] = [];
  const fadeIn = Math.min((segment.fadeInMs ?? 0) / 1000, length);
  if (fadeIn > 0) {
    filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(6)}`);
  }
  const fadeOut = Math.min((segment.fadeOutMs ?? 0) / 1000, length);
  if (fadeOut > 0) {
    const start = Math.max(0, length - fadeOut);
    filters.push(`afade=t=out:st=${start.toFixed(6)}:d=${fadeOut.toFixed(6)}`);
  }
  return filters;
};

const buildArgs = (
  options: ExportOptions,
  publicDir: string,
  output: string
): string[] => {
  const args = ["-hide_banner", "-y"];
  if (options.videoInput === "h264") {
    args.push("-f", "h264", "-r", String(options.fps), "-i", "pipe:0");
  } else {
    args.push("-f", "image2pipe", "-c:v", "mjpeg");
    args.push("-framerate", String(options.fps), "-i", "pipe:0");
  }
  const labels: string[] = [];
  const filters: string[] = [];
  options.audio.forEach((segment, index) => {
    args.push("-i", path.join(publicDir, segment.path));
    const chain = [
      `atrim=start=${segment.mediaStartMs / 1000}:end=${segment.mediaEndMs / 1000}`,
      "asetpts=PTS-STARTPTS",
      ...atempoChain(segment.speed),
      ...fadeFilters(segment),
      `volume=${segment.gain}`,
      `adelay=${Math.round(segment.outputStartMs)}:all=1`,
    ];
    filters.push(`[${index + 1}:a]${chain.join(",")}[a${index}]`);
    labels.push(`[a${index}]`);
  });
  if (labels.length > 0) {
    filters.push(
      `${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=longest[aout]`
    );
    args.push("-filter_complex", filters.join(";"));
    args.push("-map", "0:v", "-map", "[aout]");
  }
  if (options.format === "mp4" && options.videoInput === "h264") {
    args.push("-c:v", "copy");
  } else if (options.format === "webm") {
    args.push("-c:v", "libvpx-vp9", "-b:v", String(options.videoBitrate));
  } else if (options.format === "mp4") {
    args.push("-c:v", "libx264", "-b:v", String(options.videoBitrate));
    args.push("-pix_fmt", "yuv420p");
  }
  if (labels.length > 0) {
    args.push("-c:a", options.format === "webm" ? "libopus" : "aac");
    args.push("-b:a", "192k");
  }
  args.push("-t", String(options.durationMs / 1000));
  if (options.format === "mp4") {
    args.push("-movflags", "+faststart");
  }
  args.push(output);
  return args;
};

export const harnessExportServer = (): Plugin => {
  const ffmpeg = process.env.HARNESS_FFMPEG ?? "ffmpeg";
  const publicDir = process.env.HARNESS_PUBLIC ?? "";
  const outDir =
    process.env.HARNESS_OUT ?? path.resolve(publicDir, "..", "harness-out");
  const jobs = new Map<string, Job>();
  let nextJob = 1;

  const send = (
    response: ServerResponse,
    status: number,
    body: unknown
  ): void => {
    response.statusCode = status;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(body));
  };

  /** Spawns ffmpeg for one export and keeps its job until finish or cancel. */
  const startJob = (
    options: ExportOptions
  ): { jobId: string; args: string[] } => {
    mkdirSync(outDir, { recursive: true });
    const output = path.join(outDir, path.basename(options.outputPath));
    const args = buildArgs(options, publicDir, output);
    const child = spawn(ffmpeg, args);
    const job: Job = {
      process: child,
      output,
      stderr: "",
      bytes: 0,
      writes: 0,
      exit: new Promise((resolve) => {
        child.on("close", (code) => resolve(code ?? -1));
        // ffmpeg missing or not startable: without this listener the
        // error is unhandled and takes the dev server down.
        child.on("error", (error) => {
          job.stderr = `${job.stderr}${String(error)}`.slice(-4000);
          resolve(-1);
        });
      }),
    };
    child.stderr.on("data", (chunk: Buffer) => {
      job.stderr = (job.stderr + chunk.toString("utf8")).slice(-4000);
    });
    child.stdin.on("error", () => undefined);
    const id = `job-${nextJob}`;
    nextJob += 1;
    jobs.set(id, job);
    return { jobId: id, args };
  };

  /** Pipes one chunk of encoded frames into ffmpeg, waiting out backpressure. */
  const writeJob = async (job: Job, bytes: Buffer): Promise<void> => {
    job.bytes += bytes.length;
    job.writes += 1;
    if (!job.process.stdin.write(bytes)) {
      await new Promise((resolve) => job.process.stdin.once("drain", resolve));
    }
  };

  /** Closes ffmpeg's input (or kills it) and reports how the export ended. */
  const endJob = async (job: Job, cancel: boolean) => {
    if (cancel) {
      job.process.kill();
    } else {
      job.process.stdin.end();
    }
    const code = await job.exit;
    return {
      code,
      output: job.output,
      bytes: job.bytes,
      writes: job.writes,
      stderr: job.stderr.slice(-1500),
    };
  };

  /** Answers one harness export call with a status and a JSON body. */
  const handle = async (
    call: string,
    jobId: string,
    request: IncomingMessage
  ): Promise<[number, unknown]> => {
    if (call === "/start") {
      const body = (await readBody(request)).toString("utf8");
      return [200, startJob(JSON.parse(body) as ExportOptions)];
    }
    const job = jobs.get(jobId);
    if (!job) {
      return [404, { error: `No export job ${jobId}` }];
    }
    if (call === "/write") {
      await writeJob(job, await readBody(request));
      return [200, { ok: true }];
    }
    if (call === "/finish" || call === "/cancel") {
      const result = await endJob(job, call === "/cancel");
      jobs.delete(jobId);
      return [result.code === 0 ? 200 : 500, result];
    }
    return [404, { error: "Unknown export call" }];
  };

  return {
    name: "harness-export-server",
    configureServer(server) {
      server.middlewares.use("/__harness/export", async (request, response) => {
        const url = new URL(request.url ?? "/", "http://harness");
        const jobId = url.searchParams.get("job") ?? "";
        try {
          const [status, body] = await handle(url.pathname, jobId, request);
          send(response, status, body);
        } catch (error) {
          send(response, 500, { error: String(error) });
        }
      });
    },
  };
};
