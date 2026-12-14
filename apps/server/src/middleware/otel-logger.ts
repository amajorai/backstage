import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import type { MiddlewareHandler } from "hono";

const otelHonoLogger = logs.getLogger("hono");

/** The log severity of a response status. */
function severityOf(status: number) {
  if (status >= 500) {
    return { number: SeverityNumber.ERROR, text: "ERROR" };
  }
  if (status >= 400) {
    return { number: SeverityNumber.WARN, text: "WARN" };
  }
  return { number: SeverityNumber.INFO, text: "INFO" };
}

export const otelLoggerMiddleware: MiddlewareHandler = async (c, next) => {
  const start = Date.now();
  await next();
  const duration = Date.now() - start;
  const status = c.res.status;

  const severity = severityOf(status);

  otelHonoLogger.emit({
    severityNumber: severity.number,
    severityText: severity.text,
    body: `${c.req.method} ${c.req.path} ${status} ${duration}ms`,
    attributes: {
      "http.method": c.req.method,
      "http.route": c.req.path,
      "http.status_code": status,
      "http.duration_ms": duration,
      "http.request_id": c.get("requestId"),
    },
  });
};
