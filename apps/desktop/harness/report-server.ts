// Dev stand-in for the way Rust sends a problem report: the harness page
// posts it here, and the dev server hands it to a site running on this
// computer (SITE, http://localhost:3001 by default), like the app without an
// Origin header. Without a site it answers 502.
import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";

const SITE = process.env.SITE ?? "http://localhost:3001";

const readText = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
};

export const harnessReportServer = (): Plugin => ({
  name: "harness-report-server",
  configureServer(server) {
    server.middlewares.use(
      "/__harness/client-errors",
      async (request, response) => {
        try {
          const answer = await fetch(`${SITE}/api/client-errors`, {
            body: await readText(request),
            headers: { "content-type": "application/json" },
            method: "POST",
          });
          response.statusCode = answer.status;
          response.setHeader("content-type", "application/json");
          response.end(await answer.text());
        } catch {
          response.statusCode = 502;
          response.end("{}");
        }
      }
    );
  },
});
