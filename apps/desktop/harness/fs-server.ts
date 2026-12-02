// Directory listings and stat for the harness public folder, so the app's
// folder scans (recordings library) work over HTTP. Dev only.
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export const harnessFsServer = (publicDir: string): Plugin => ({
  name: "harness-fs-server",
  configureServer(server) {
    server.middlewares.use("/__harness/fs", (req, res) => {
      const url = new URL(req.url ?? "/", "http://harness");
      const requested = url.searchParams.get("path") ?? "/";
      const target = path.join(publicDir, path.normalize(requested));
      if (!target.startsWith(path.resolve(publicDir))) {
        res.statusCode = 403;
        res.end("{}");
        return;
      }
      res.setHeader("content-type", "application/json");
      try {
        const info = statSync(target);
        if (url.pathname === "/readdir") {
          const entries = readdirSync(target, { withFileTypes: true }).map(
            (entry) => ({
              name: entry.name,
              isDirectory: entry.isDirectory(),
              isFile: entry.isFile(),
              isSymlink: entry.isSymbolicLink(),
            })
          );
          res.end(JSON.stringify(entries));
          return;
        }
        res.end(
          JSON.stringify({
            exists: true,
            isDirectory: info.isDirectory(),
            isFile: info.isFile(),
            size: info.size,
            mtime: info.mtimeMs,
          })
        );
      } catch {
        if (url.pathname === "/readdir") {
          res.statusCode = 404;
          res.end("[]");
          return;
        }
        res.end(JSON.stringify({ exists: false }));
      }
    });
  },
});
