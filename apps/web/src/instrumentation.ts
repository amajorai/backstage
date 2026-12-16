import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Stacks of server errors name the source files and lines.
    process.setSourceMapsEnabled(true);

    const { registerOTel } = await import("@vercel/otel");

    const token = process.env.AXIOM_TOKEN;
    const dataset = process.env.AXIOM_DATASET;
    const domain = process.env.AXIOM_DOMAIN ?? "api.axiom.co";

    if (!(token && dataset)) {
      return;
    }

    registerOTel({
      serviceName: "backstage-web",
      traceExporter: new OTLPTraceExporter({
        url: `https://${domain}/v1/traces`,
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Axiom-Dataset": dataset,
        },
      }),
    });
  }
}

function header(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Every error the server hits while rendering a page or answering a route,
 * as one log line, kept 30 days (and in Axiom when the server has a token). The digest is
 * the error id the visitor's error screen shows, and the request id is the
 * one proxy.ts gave the request.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context
) => {
  const { logLine, sendToAxiom } = await import("./lib/server-log");
  const { redactSecrets } = await import("./lib/redact");
  const { stripUrlQuery } = await import("./lib/tracing");
  const err = error as { digest?: unknown; message?: unknown; stack?: unknown };
  const record = logLine("error", "server_error", {
    requestId: header(request.headers, "x-request-id"),
    errorId: typeof err.digest === "string" ? err.digest : undefined,
    method: request.method,
    path: redactSecrets(stripUrlQuery(request.path)),
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    message:
      typeof err.message === "string"
        ? redactSecrets(err.message).slice(0, 1000)
        : String(error),
    stack:
      typeof err.stack === "string"
        ? redactSecrets(err.stack).slice(0, 8000)
        : undefined,
    userAgent: header(request.headers, "user-agent")?.slice(0, 300),
  });
  const keep =
    process.env.NEXT_RUNTIME === "nodejs"
      ? (await import("./lib/problem-log")).keepProblem(record)
      : undefined;
  await Promise.all([sendToAxiom(record), keep]);
};
