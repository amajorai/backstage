// Example data for the browser harness: two recording projects (a short test
// video with audio, a camera track, cursor telemetry and a poster) and a few
// gallery images. Everything goes to a scratch folder, never into the repo.
// Needs ffmpeg on PATH (or HARNESS_FFMPEG). Run from apps/desktop:
//   bun harness/make-fixtures.ts [outDir]
// then start the harness with HARNESS_PUBLIC=<outDir>.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const out = path.resolve(
  process.argv[2] ?? path.resolve(__dirname, "..", ".harness", "public")
);
const ffmpeg = process.env.HARNESS_FFMPEG ?? "ffmpeg";

const run = (args: string[]): void => {
  const result = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`ffmpeg failed: ${args.join(" ")}`);
  }
};

const DURATION_S = 8;
const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;

interface RecordingFixture {
  id: string;
  name: string;
  kind: "recording" | "imported";
  pattern: string;
  camera: boolean;
  createdAt: string;
}

const recordings: RecordingFixture[] = [
  {
    id: "rec-demo-walkthrough",
    name: "Product walkthrough",
    kind: "recording",
    pattern: "testsrc2",
    camera: true,
    createdAt: "2026-11-28T10:15:00.000Z",
  },
  {
    id: "rec-demo-imported",
    name: "Imported clip with a fairly long name that should truncate",
    kind: "imported",
    pattern: "smptehdbars",
    camera: false,
    createdAt: "2026-11-20T08:00:00.000Z",
  },
];

const cursorTrack = () => {
  const moves: [number, number, number][] = [];
  for (let t = 0; t <= DURATION_S * 1000; t += 16) {
    const p = t / (DURATION_S * 1000);
    moves.push([
      t,
      Number((0.2 + 0.6 * p + 0.05 * Math.sin(p * 12)).toFixed(4)),
      Number((0.3 + 0.3 * Math.sin(p * Math.PI)).toFixed(4)),
    ]);
  }
  const clicks: [number, number, number, "left", 0 | 1][] = [];
  for (const t of [1500, 4200, 6400]) {
    const move = moves.find((m) => m[0] >= t) ?? moves[0];
    clicks.push([t, move[1], move[2], "left", 1]);
    clicks.push([t + 90, move[1], move[2], "left", 0]);
  }
  return { schemaVersion: 1, moves, clicks };
};

const writeRecording = (dir: string, fixture: RecordingFixture): void => {
  mkdirSync(dir, { recursive: true });
  run([
    "-f", "lavfi", "-i", `${fixture.pattern}=size=${WIDTH}x${HEIGHT}:rate=${FPS}:duration=${DURATION_S}`,
    "-f", "lavfi", "-i", `sine=frequency=330:duration=${DURATION_S}`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "32", "-pix_fmt", "yuv420p",
    "-g", String(FPS), "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
    path.join(dir, "display.mp4"),
  ]);
  run([
    "-ss", "2", "-i", path.join(dir, "display.mp4"), "-frames:v", "1",
    "-vf", "scale=640:-2", path.join(dir, "poster.jpg"),
  ]);
  const sources: Record<string, unknown> = {
    display: {
      path: "display.mp4",
      width: WIDTH,
      height: HEIGHT,
      fps: FPS,
      durationMs: DURATION_S * 1000,
      offsetMs: 0,
      hasAudio: true,
    },
  };
  if (fixture.camera) {
    run([
      "-f", "lavfi", "-i", `mandelbrot=size=320x320:rate=${FPS}`,
      "-t", String(DURATION_S), "-c:v", "libx264", "-preset", "veryfast",
      "-crf", "34", "-pix_fmt", "yuv420p", "-g", String(FPS),
      "-movflags", "+faststart", path.join(dir, "camera.mp4"),
    ]);
    sources.camera = {
      path: "camera.mp4", width: 320, height: 320, fps: FPS,
      durationMs: DURATION_S * 1000, offsetMs: 0,
    };
    writeFileSync(path.join(dir, "cursor.json"), JSON.stringify(cursorTrack()));
    sources.cursorPath = "cursor.json";
    sources.capture = {
      mode: "screen",
      rect: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
      scaleFactor: 1,
      monitorName: "Display 1",
    };
  }
  const project = {
    schemaVersion: 1,
    id: fixture.id,
    name: fixture.name,
    createdAt: fixture.createdAt,
    updatedAt: fixture.createdAt,
    kind: fixture.kind,
    sources,
    edit: {
      clips: [
        { id: "clip-1", sourceStart: 0, sourceEnd: 3200, speed: 1 },
        { id: "clip-2", sourceStart: 3800, sourceEnd: DURATION_S * 1000, speed: 1.5 },
      ],
      zooms: fixture.camera
        ? [
            {
              id: "zoom-1", start: 1200, end: 2900, scale: 2,
              focus: { mode: "cursor" }, origin: "auto",
            },
            {
              id: "zoom-2", start: 5200, end: 7000, scale: 1.6,
              focus: { mode: "fixed", x: 0.7, y: 0.4 }, origin: "manual",
            },
          ]
        : [],
    },
  };
  writeFileSync(path.join(dir, "project.json"), JSON.stringify(project, null, 2));
};

for (const fixture of recordings) {
  writeRecording(path.join(out, "appdata", "recordings", fixture.id), fixture);
}
// The video-editor-only harness page opens `/demo`.
writeRecording(path.join(out, "demo"), { ...recordings[0], id: "demo" });

// Gallery images: a preview.webp per thumbnail id (see lib/thumbnail-storage).
const images = [
  { id: "img-0001", pattern: "gradients=size=1280x720:c0=0x1f2937:c1=0xc21a34:seed=3" },
  { id: "img-0002", pattern: "gradients=size=1280x720:c0=0x0f766e:c1=0xfacc15:seed=7" },
  { id: "img-0003", pattern: "testsrc2=size=1280x720" },
  { id: "img-0004", pattern: "gradients=size=1080x1080:c0=0x111827:c1=0x60a5fa:seed=11" },
  { id: "img-0005", pattern: "smptebars=size=1280x720" },
  { id: "img-0006", pattern: "gradients=size=1280x720:c0=0xf97316:c1=0x7c2d12:seed=5" },
];
for (const image of images) {
  const dir = path.join(out, "appdata", "thumbnails", image.id);
  mkdirSync(dir, { recursive: true });
  run(["-f", "lavfi", "-i", image.pattern, "-frames:v", "1", "-vf", "scale=480:-2", path.join(dir, "preview.webp")]);
  run(["-f", "lavfi", "-i", image.pattern, "-frames:v", "1", path.join(dir, "full.png")]);
}

console.log(`Fixtures written to ${out}`);
