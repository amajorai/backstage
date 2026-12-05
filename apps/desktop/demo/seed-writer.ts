// Dev only: lets the running demo write its example data back to
// `demo/public/seed/` (see `saveSeed` in runtime/seed.ts). Saving the manifest
// also removes seed files it no longer lists.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import type { Plugin } from "vite";

const body = (req: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".webm": "video/webm",
  ".webp": "image/webp",
};

const RANGE = /^bytes=(\d*)-(\d*)$/;

const mimeOf = (file: string): string =>
  TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";

const prune = (dir: string, keep: Set<string>, seedDir: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      prune(full, keep, seedDir);
      if (readdirSync(full).length === 0) {
        rmdirSync(full);
      }
    } else if (
      !keep.has(full) &&
      full !== path.join(seedDir, "manifest.json")
    ) {
      rmSync(full);
    }
  }
};

export const demoSeedWriter = (seedDir: string): Plugin => ({
  name: "demo-seed-writer",
  apply: "serve",
  configureServer(server) {
    // Vite lists the public folder once at start and the seed folder is not
    // watched, so serve seed files from disk: a seed saved a moment ago loads
    // on the next reload.
    server.middlewares.use("/seed", (req, res, next) => {
      const url = new URL(req.url ?? "/", "http://demo");
      const target = path.join(
        seedDir,
        path.normalize(decodeURIComponent(url.pathname))
      );
      if (
        !(
          target.startsWith(path.resolve(seedDir) + path.sep) &&
          existsSync(target)
        )
      ) {
        next();
        return;
      }
      const file = readFileSync(target);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", mimeOf(target));
      res.setHeader("Accept-Ranges", "bytes");
      // A video seeks with range requests.
      const range = RANGE.exec(req.headers.range ?? "");
      if (range) {
        const start = range[1] ? Number(range[1]) : 0;
        const end = range[2]
          ? Math.min(Number(range[2]), file.length - 1)
          : file.length - 1;
        res.statusCode = 206;
        res.setHeader("Content-Range", `bytes ${start}-${end}/${file.length}`);
        res.end(file.subarray(start, end + 1));
        return;
      }
      res.end(file);
    });
    server.middlewares.use("/__demo/seed", async (req, res) => {
      const url = new URL(req.url ?? "/", "http://demo");
      const data = await body(req);
      if (url.searchParams.has("manifest")) {
        const manifest = JSON.parse(data.toString("utf8")) as {
          files: [string, number][];
        };
        mkdirSync(seedDir, { recursive: true });
        prune(
          seedDir,
          new Set(manifest.files.map(([file]) => path.join(seedDir, file))),
          seedDir
        );
        writeFileSync(path.join(seedDir, "manifest.json"), data);
        res.end("ok");
        return;
      }
      const target = path.join(
        seedDir,
        path.normalize(url.searchParams.get("path") ?? "")
      );
      if (!target.startsWith(path.resolve(seedDir) + path.sep)) {
        res.statusCode = 403;
        res.end("outside the seed folder");
        return;
      }
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, data);
      res.end("ok");
    });
  },
});
