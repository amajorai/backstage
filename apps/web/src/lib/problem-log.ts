import type { Collection, Filter } from "mongodb";
import type { LogRecord } from "./server-log";

/**
 * Error lines kept for 30 days in the site's own database, so a problem can
 * be found by the error id a person sent, the request id, the account id or
 * the time (scripts/find-problem.ts). Vercel's own log forgets within hours.
 * The database removes a line by itself when it is 30 days old.
 */

export const KEEP_DAYS = 30;
const COLLECTION = "problem_log";
const DAY_MS = 86_400_000;
/** Anyone can send a report, so the collection has a size it stops at. */
const MAX_LINES = 20_000;
const MAX_ATTACHED_LOGS = 1000;
const WRITE_WAIT_MS = 4000;

export interface ProblemLine extends Record<string, unknown> {
  accountId?: string;
  at: Date;
  errorId?: string;
  event: string;
  hasLog?: boolean;
  requestId?: string;
}

/** The stored form of a log line. */
export function toProblemLine(record: LogRecord, log?: string): ProblemLine {
  const { time, userId, ...rest } = record;
  const known = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined)
  );
  return {
    ...known,
    at: new Date(time),
    event: record.event,
    ...(typeof userId === "string" ? { accountId: userId } : {}),
    ...(log ? { hasLog: true, log } : {}),
  };
}

export interface ProblemSearch {
  /** The id of a signed-in visitor's account. */
  account?: string;
  /** An error id or a request id. */
  id?: string;
  since?: Date;
  until?: Date;
}

/** The database question for a search. */
export function problemFilter(search: ProblemSearch): Filter<ProblemLine> {
  const filter: Filter<ProblemLine> = {};
  if (search.id) {
    filter.$or = [{ errorId: search.id }, { requestId: search.id }];
  }
  if (search.account) {
    filter.accountId = search.account;
  }
  if (search.since || search.until) {
    filter.at = {
      ...(search.since ? { $gte: search.since } : {}),
      ...(search.until ? { $lte: search.until } : {}),
    };
  }
  return filter;
}

const AGO = /^(\d{1,4})([mhd])$/;
const UNIT_MS = { d: DAY_MS, h: 3_600_000, m: 60_000 } as const;

/** "30m", "24h", "7d" before `now`, or a date; null when it is neither. */
export function parseWhen(text: string, now = new Date()): Date | null {
  const ago = AGO.exec(text);
  if (ago) {
    const unit = UNIT_MS[ago[2] as keyof typeof UNIT_MS];
    return new Date(now.getTime() - Number(ago[1]) * unit);
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

let opened: Promise<Collection<ProblemLine>> | undefined;

/** The collection, with its indexes; they are made on the first use. */
export function problemLog(): Promise<Collection<ProblemLine>> {
  opened ??= (async () => {
    const { downloadEmailDatabase } = await import("./download-email-database");
    const lines = (await downloadEmailDatabase()).collection<ProblemLine>(
      COLLECTION
    );
    await lines.createIndexes([
      { expireAfterSeconds: (KEEP_DAYS * DAY_MS) / 1000, key: { at: 1 } },
      { key: { errorId: 1 } },
      { key: { requestId: 1 } },
      { key: { accountId: 1, at: -1 } },
      { key: { hasLog: 1 }, sparse: true },
    ]);
    return lines;
  })().catch((error) => {
    opened = undefined;
    throw error;
  });
  return opened;
}

/**
 * Why a line was not stored whole. The answer to a desktop report has it too,
 * so it never says more than this.
 */
export type NotKept =
  | "failed"
  | "full"
  | "log_left_out"
  | "no_access"
  | "not_set_up"
  | "too_slow";

/** MongoDB's numbers for a refused sign-in or a missing right. */
const NO_ACCESS_CODES = new Set<unknown>([13, 18, 8000]);

/** The reason behind an error of the database. */
export function notKeptReason(error: unknown): NotKept {
  const { code } = (error ?? {}) as { code?: unknown };
  return NO_ACCESS_CODES.has(code) ? "no_access" : "failed";
}

async function write(
  record: LogRecord,
  log?: string
): Promise<NotKept | undefined> {
  const lines = await problemLog();
  if ((await lines.estimatedDocumentCount()) >= MAX_LINES) {
    return "full";
  }
  const roomForLog =
    !log ||
    (await lines.countDocuments(
      { hasLog: true },
      { limit: MAX_ATTACHED_LOGS }
    )) < MAX_ATTACHED_LOGS;
  await lines.insertOne(toProblemLine(record, roomForLog ? log : undefined));
  return roomForLog ? undefined : "log_left_out";
}

/** Stores a line, or says why not; `error` is the database's own error. */
async function tryToKeep(
  record: LogRecord,
  log?: string
): Promise<{ error?: unknown; reason?: NotKept }> {
  if (!process.env.DATABASE_URL) {
    return { reason: "not_set_up" };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ reason: NotKept }>((resolve) => {
    timer = setTimeout(() => resolve({ reason: "too_slow" }), WRITE_WAIT_MS);
  });
  const result = await Promise.race([
    write(record, log).then(
      (reason) => ({ reason }),
      (error: unknown) => ({ error, reason: notKeptReason(error) })
    ),
    late,
  ]);
  clearTimeout(timer);
  return result;
}

/**
 * Keeps a line. Undefined when it was stored whole, else the reason. Never
 * throws and never waits long: the server's own output already has the line.
 */
export async function keepProblem(
  record: LogRecord,
  log?: string
): Promise<NotKept | undefined> {
  const { error, reason } = await tryToKeep(record, log);
  if (reason) {
    // Only the error's name and number: its text can hold the server's address.
    const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
    console.warn(
      JSON.stringify({
        event: "problem_log_not_kept",
        code,
        error: name,
        errorId: record.errorId,
        level: "warn",
        reason,
        requestId: record.requestId,
        time: new Date().toISOString(),
      })
    );
  }
  return reason;
}
