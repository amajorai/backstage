// Reports of what went wrong, for our own site. An error nobody caught is
// reported by the app itself, while Diagnostic Logging is on (Rust holds it
// to that, `src-tauri/src/telemetry/problem_report.rs`); a problem the user
// describes goes when they press Send. Everything is redacted here first.
// Rust adds the app version and the system, and is the only way out: the
// window's CSP does not have the site.

import { invoke } from "@tauri-apps/api/core";
import { type AppTrail, appTrail, cleanText } from "@/lib/app-trail";

type OwnReportKind = "error" | "rejection" | "render";

/** A report as Rust accepts it (`ProblemReport`), nothing else. */
export interface ProblemReport {
  errorId: string;
  kind: OwnReportKind | "problem";
  log?: string;
  message: string;
  /** ISO 8601. */
  occurredAt: string;
  page?: string;
  stack?: string;
  steps: string[];
}

const MAX_MESSAGE = 2000;
const MAX_DESCRIPTION = 4000;
const MAX_STACK = 8000;
/** The site reads 100,000 characters of JSON; this leaves room for the rest. */
const MAX_JSON = 90_000;
/** Different errors the app reports by itself in one run. */
const MAX_OWN_REPORTS = 20;
const PAGE = /^[a-z0-9-]{1,40}$/i;

/** Short enough to read out loud, and the site can search for it. */
export const newErrorId = (): string => crypto.randomUUID().slice(0, 8);

/** What a thrown value says. An unknown object is not copied: it can hold anything. */
export function describeThrown(thrown: unknown): {
  message: string;
  stack?: string;
} {
  if (thrown instanceof Error) {
    const cause =
      thrown.cause instanceof Error ? ` (cause: ${thrown.cause.message})` : "";
    return {
      message: cleanText(
        `${thrown.name}: ${thrown.message}${cause}`,
        MAX_MESSAGE
      ),
      stack: thrown.stack ? cleanText(thrown.stack, MAX_STACK) : undefined,
    };
  }
  if (typeof thrown === "string" && thrown.trim() !== "") {
    return { message: cleanText(thrown, MAX_MESSAGE) };
  }
  const message = (thrown as { message?: unknown } | null | undefined)?.message;
  if (typeof message === "string" && message !== "") {
    return { message: cleanText(message, MAX_MESSAGE) };
  }
  return { message: `A thrown ${thrown === null ? "null" : typeof thrown}` };
}

/** Errors that are not a fault of the app and that nobody can act on. */
const NOISE = [
  /ResizeObserver loop/,
  /^AbortError\b/,
  /^Script error\.?$/,
] as const;

const around = (trail: AppTrail, now: Date) => {
  const page = trail.page();
  return {
    occurredAt: now.toISOString(),
    page: page && PAGE.test(page) ? page : undefined,
    steps: trail.steps(),
  };
};

interface OwnReportsOptions {
  newId?: () => string;
  now?: () => Date;
  send: (report: ProblemReport) => Promise<unknown>;
  trail: AppTrail;
}

/**
 * Reports errors the app did not catch. The same error goes once per run,
 * and a run reports a limited number. Returns the error id to show (the first
 * one when the error came before), or null for what is not reported. Never
 * throws and never waits.
 */
export function createOwnReports({
  newId = newErrorId,
  now = () => new Date(),
  send,
  trail,
}: OwnReportsOptions) {
  const ids = new Map<string, string>();
  return (kind: OwnReportKind, thrown: unknown): string | null => {
    try {
      const { message, stack } = describeThrown(thrown);
      if (kind !== "render" && NOISE.some((noise) => noise.test(message))) {
        return null;
      }
      const same = `${message}\n${stack ?? ""}`;
      const known = ids.get(same);
      if (known) {
        return known;
      }
      const errorId = newId();
      const { steps, ...rest } = around(trail, now());
      trail.noteLog("error", `Not caught (${kind}), error id ${errorId}`, {
        message,
        stack,
      });
      if (ids.size < MAX_OWN_REPORTS) {
        ids.set(same, errorId);
        send({ errorId, kind, message, stack, steps, ...rest }).catch(
          () => undefined
        );
      }
      return errorId;
    } catch {
      return null;
    }
  };
}

/** A report whose JSON the site reads: the log gives up its oldest part. */
function fitted(report: ProblemReport): ProblemReport {
  let { log } = report;
  while (log && JSON.stringify({ ...report, log }).length > MAX_JSON) {
    log = log.slice(Math.ceil(log.length / 4));
  }
  return { ...report, log };
}

interface Described {
  /** The error the user saw, when the report is about one. */
  errorId?: string;
  /** The app log, when they attached it. */
  log?: string;
  text: string;
}

/** The report of a problem the user described. */
export function describedProblem(
  { errorId, log, text }: Described,
  trail: AppTrail = appTrail,
  now = new Date()
): ProblemReport {
  return fitted({
    errorId: errorId ?? newErrorId(),
    kind: "problem",
    log: log || undefined,
    message:
      cleanText(text.trim(), MAX_DESCRIPTION) || "No description was written.",
    ...around(trail, now),
  });
}

const RATE_LIMITED = "telemetry:rate_limited";
const UNAVAILABLE = "unavailable";

/** Sends a report through Rust. Rejects when it did not arrive. */
export async function sendReport(report: ProblemReport): Promise<void> {
  const receipt = await invoke<{ sent?: boolean } | null>(
    "problem_report_send",
    { report }
  );
  if (receipt?.sent !== true) {
    throw new Error(UNAVAILABLE);
  }
}

/** Why a report the user sent did not arrive, in plain words. */
export function sendFailureText(error: unknown): string {
  if (error === RATE_LIMITED) {
    return "You sent several reports just now. Wait a minute, then try again.";
  }
  if (error instanceof Error && error.message === UNAVAILABLE) {
    return "This copy of Backstage cannot send reports.";
  }
  return "The report did not go through. Check your connection, then try again.";
}

/** Reports an error the app did not catch; see `createOwnReports`. */
export const reportUncaught = createOwnReports({
  send: sendReport,
  trail: appTrail,
});
