import { initTracing } from "./tracing.js";

initTracing();

import { auth } from "@backstage/auth";
import { sendDownloadLink } from "@backstage/auth/download-link";
import { client } from "@backstage/db";
import { env } from "@backstage/env/server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { requestId } from "hono/request-id";
import { downloadEmailBudget } from "./download-email/budget.js";
import { hideLinkToken } from "./lib/hide-link-token.js";
import { posthog } from "./lib/posthog.js";
import { onShutdown } from "./lib/shutdown.js";
import { otelMiddleware } from "./middleware/otel.js";
import { otelLoggerMiddleware } from "./middleware/otel-logger.js";
import { openProblems, prepareProblems } from "./problems/log.js";
import { polarRouter } from "./routes/polar.js";
import { problemsRouter } from "./routes/problems.js";
import { sendDownloadRouter } from "./routes/send-download.js";
import { socialRouter } from "./routes/social.js";
import { togetherRouter } from "./routes/together.js";
import { readSocialConfig } from "./social/config.js";
import { personOf } from "./social/person.js";
import { startScheduler } from "./social/scheduler.js";
import { openSocial, prepareSocial } from "./social/store.js";
import { readTogetherConfig } from "./together/config.js";
import { ownerOf } from "./together/owner.js";
import { openTogether, prepareTogether } from "./together/store.js";

const ALLOWED_ORIGINS = [
  env.CORS_ORIGIN,
  // Tauri desktop app origins (macOS uses tauri://, Windows/Linux use https://tauri.localhost)
  "tauri://localhost",
  "https://tauri.localhost",
];

const app = new Hono();

// Every request gets a request id: the caller's X-Request-Id when well formed
// (the website passes on the one it gave the visitor's request), else a new
// one. The response carries it back, and the log lines and traces name it.
app.use(requestId());
app.use(logger((line) => console.log(hideLinkToken(line))));
app.use(otelMiddleware);
app.use(otelLoggerMiddleware);
app.use(
  "/*",
  cors({
    origin: (origin) => (ALLOWED_ORIGINS.includes(origin) ? origin : null),
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
    exposeHeaders: ["X-Request-Id"],
    credentials: true,
  })
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));
app.route("/api/polar", polarRouter);

const problems = openProblems(client);
app.route("/api/problems", problemsRouter(problems));
const downloadEmails = downloadEmailBudget(client);
app.route(
  "/api/send-download",
  sendDownloadRouter(downloadEmails, sendDownloadLink)
);
await Promise.all([prepareProblems(problems), downloadEmails.prepare()]);

const socialConfig = readSocialConfig(env);
const social = socialConfig ? openSocial(client, socialConfig) : null;
app.route(
  "/api/social",
  socialRouter(social, (request) =>
    personOf(
      request,
      (headers) => auth.api.getSession({ headers }),
      ALLOWED_ORIGINS
    )
  )
);
if (social) {
  await prepareSocial(social);
  onShutdown(startScheduler(social).stop);
}

const togetherConfig = readTogetherConfig(env);
const together = togetherConfig ? openTogether(client, togetherConfig) : null;
app.route("/api/together", togetherRouter(together, ownerOf));
if (together) {
  await prepareTogether(together);
}

app.get("/", (c) => {
  return c.text("OK");
});

app.onError((err, c) => {
  const id = c.get("requestId");
  console.error(
    JSON.stringify({
      time: new Date().toISOString(),
      level: "error",
      event: "server_error",
      service: "backstage-server",
      requestId: id,
      method: c.req.method,
      path: hideLinkToken(c.req.path),
      message: `${err.name}: ${err.message}`.slice(0, 1000),
      stack: err.stack?.slice(0, 8000),
    })
  );
  posthog?.captureException(err, undefined, { requestId: id });
  return c.json({ error: "Internal Server Error", requestId: id }, 500);
});

export default app;
