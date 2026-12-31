import { after, type NextRequest } from "next/server";
import { readableDesktopStack } from "@/lib/desktop-maps";
import {
  DESKTOP_REPORT_MAX,
  isDesktopReport,
  parseDesktopReport,
} from "@/lib/desktop-report";
import { keepProblem } from "@/lib/problem-log";
import { readableStack } from "@/lib/readable-stack";
import { redactPrivate } from "@/lib/redact";
import { logLine, sendToAxiom, windowLimiter } from "@/lib/server-log";
import { sessionUserId } from "@/lib/session-user";
import {
  CLIENT_ERROR_MAX_BYTES,
  parseClientErrorReport,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from "@/lib/tracing";

export const dynamic = "force-dynamic";

// A browser reports an error it showed or caught (lib/error-report.ts), with
// the error id the visitor sees, so a pasted id finds this log line. A
// missing page is logged as info, everything else as an error. A signed-in
// visitor's account id is added here, from the session, never from the
// report. The stack's minified places are turned into source files and lines.
//
// The desktop app sends its reports here too (lib/desktop-report.ts), with
// the app log when the person attached it. Its stack becomes readable with the
// maps on that version's release (lib/desktop-maps.ts).
//
// Errors are kept 30 days on the account server (lib/problem-log.ts).

/** The visitor's address: Vercel sets x-real-ip from the connection. */
function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Reports one address may send a minute. */
const allow = windowLimiter(20, 60_000);

/** Browsers name the page's origin; another site's page may not report. */
function fromThisSite(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  try {
    const host = new URL(origin).host;
    return (
      host === request.headers.get("host") ||
      host === request.headers.get("x-forwarded-host")
    );
  } catch {
    return false;
  }
}

/**
 * A report of the desktop app: "kept" says whether it was stored whole, and
 * "notKept" why it was not.
 */
async function takeDesktopReport(
  body: unknown,
  request: NextRequest,
  requestId: string
): Promise<Response> {
  const report = parseDesktopReport(body);
  if (!report) {
    return new Response(null, { status: 400 });
  }
  const { log, ...fields } = report;
  const stack = report.stack && (await readableDesktopStack(report));
  const record = logLine(
    report.kind === "problem" ? "info" : "error",
    report.kind === "problem" ? "desktop_problem" : "desktop_error",
    {
      requestId,
      ...fields,
      stack,
      attachedLog: log ? `${log.length} characters` : undefined,
      country: request.headers.get("x-vercel-ip-country") ?? undefined,
    }
  );
  after(() => sendToAxiom(record));
  const notKept = await keepProblem(record, log);
  return Response.json({
    errorId: report.errorId,
    kept: !notKept,
    notKept,
    requestId,
  });
}

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const answer = (status: number) =>
    new Response(null, {
      status,
      headers: { [REQUEST_ID_HEADER]: requestId },
    });

  if (!fromThisSite(request)) {
    return answer(403);
  }
  if (!allow(clientIp(request.headers))) {
    return answer(429);
  }
  const text = await request.text().catch(() => "");
  if (text.length === 0 || text.length > DESKTOP_REPORT_MAX) {
    return answer(400);
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    return answer(400);
  }
  if (isDesktopReport(body)) {
    const response = await takeDesktopReport(body, request, requestId);
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  }
  if (text.length > CLIENT_ERROR_MAX_BYTES) {
    return answer(400);
  }
  const report = parseClientErrorReport(body);
  if (!report) {
    return answer(400);
  }

  const userId = await sessionUserId(request.headers.get("cookie"), requestId);
  const { build: pageBuild, message, stack, ...rest } = report;
  const missing = report.kind === "not_found";
  const record = logLine(
    missing ? "info" : "error",
    missing ? "client_not_found" : "client_error",
    {
      requestId,
      ...rest,
      message: redactPrivate(message),
      stack: stack ? redactPrivate(await readableStack(stack)) : undefined,
      source: "web",
      pageBuild,
      userId: userId ?? undefined,
      userAgent: request.headers.get("user-agent")?.slice(0, 300),
      language: request.headers.get("accept-language")?.slice(0, 100),
      country: request.headers.get("x-vercel-ip-country") ?? undefined,
    }
  );
  after(() =>
    Promise.all([
      sendToAxiom(record),
      missing ? undefined : keepProblem(record),
    ])
  );
  return answer(204);
}
