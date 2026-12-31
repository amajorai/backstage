import { redactPrivate } from "./redact";

/**
 * A report the desktop app sends to app/api/client-errors: an error it
 * caught by itself, or a problem a person described, with the app log when
 * they attached it. The app has redacted it; everything is redacted again
 * here, because anyone can send anything to a public address.
 */

const KINDS = [
  "error",
  "rejection",
  "render",
  "panic",
  "crash",
  "problem",
] as const;

export type DesktopReportKind = (typeof KINDS)[number];

export interface DesktopReport {
  appVersion: string;
  errorId: string;
  kind: DesktopReportKind;
  /** The end of the app log, only when the person attached it. */
  log?: string;
  message: string;
  /** When it happened; the report can arrive later, after being offline. */
  occurredAt?: string;
  os?: string;
  /** The page of the app it happened on. */
  page?: string;
  source: "desktop";
  stack?: string;
  /** The last things the app did before, oldest first. */
  steps?: string[];
}

/** The largest desktop report the server reads, in characters. */
export const DESKTOP_REPORT_MAX = 100_000;
const MAX_LOG = 64_000;
const MAX_MESSAGE = 4000;
const MAX_STACK = 8000;
const MAX_STEPS = 30;
const MAX_STEP = 200;

const ERROR_ID = /^[A-Za-z0-9_-]{4,64}$/;
const VERSION = /^[0-9A-Za-z.+-]{1,40}$/;
const PAGE = /^[a-z0-9-]{1,40}$/i;
const TIME = /^\d{4}-\d{2}-\d{2}T[\d:.]{5,12}Z$/;

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length > 0
    ? redactPrivate(value.slice(0, max))
    : undefined;
}

function shaped(value: unknown, shape: RegExp): string | undefined {
  return typeof value === "string" && shape.test(value) ? value : undefined;
}

/** Whether a body says it comes from the desktop app. */
export function isDesktopReport(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as { source?: unknown }).source === "desktop"
  );
}

/** The known fields of a desktop report, bounded and redacted, or null. */
export function parseDesktopReport(body: unknown): DesktopReport | null {
  if (!isDesktopReport(body)) {
    return null;
  }
  const raw = body as Record<string, unknown>;
  const kind = KINDS.find((known) => known === raw.kind);
  const errorId = shaped(raw.errorId, ERROR_ID);
  const appVersion = shaped(raw.appVersion, VERSION);
  const message = text(raw.message, MAX_MESSAGE);
  if (!(kind && errorId && appVersion && message)) {
    return null;
  }
  const steps = Array.isArray(raw.steps)
    ? raw.steps
        .slice(-MAX_STEPS)
        .map((step) => text(step, MAX_STEP))
        .filter((step) => step !== undefined)
    : [];
  return {
    appVersion,
    errorId,
    kind,
    log:
      typeof raw.log === "string" && raw.log.length > 0
        ? redactPrivate(raw.log.slice(-MAX_LOG))
        : undefined,
    message,
    occurredAt: shaped(raw.occurredAt, TIME),
    os: text(raw.os, 120),
    page: shaped(raw.page, PAGE),
    source: "desktop",
    stack: text(raw.stack, MAX_STACK),
    steps: steps.length > 0 ? steps : undefined,
  };
}
