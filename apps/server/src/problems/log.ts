import type { Collection, Db, Filter } from "mongodb";

/**
 * Error lines of the site and the desktop app, kept for 30 days, so a problem
 * can be found by the error id a person sent, the request id, the account id
 * or the time (find-problem.ts). The database removes a line by itself when
 * it is 30 days old.
 */

export const KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
/** Anyone can send a report, so the collection has a size it stops at. */
const MAX_LINES = 20_000;
const MAX_ATTACHED_LOGS = 1000;

/** What a line can say about an error. */
export type ProblemValue = boolean | null | number | string | string[];
export type ProblemRecord = Record<string, ProblemValue> & { event: string };

export interface ProblemLine extends Record<string, unknown> {
  accountId?: string;
  at: Date;
  errorId?: string;
  event: string;
  hasLog?: boolean;
  requestId?: string;
}

export type Problems = Collection<ProblemLine>;

/** Why a line was not stored whole. */
export type NotKept = "full" | "log_left_out";

/** The stored form of a line. `at` is this server's time. */
export function toProblemLine(
  record: ProblemRecord,
  at: Date,
  log?: string
): ProblemLine {
  const { time, userId, ...rest } = record;
  return {
    ...rest,
    at,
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

export const openProblems = (db: Db): Problems =>
  db.collection<ProblemLine>("problem_log");

/** Makes the indexes. Safe to run on every start and by two servers at once. */
export async function prepareProblems(lines: Problems): Promise<void> {
  await lines.createIndexes([
    { expireAfterSeconds: (KEEP_DAYS * DAY_MS) / 1000, key: { at: 1 } },
    { key: { errorId: 1 } },
    { key: { requestId: 1 } },
    { key: { accountId: 1, at: -1 } },
    { key: { hasLog: 1 }, sparse: true },
  ]);
}

/** Stores a line. Undefined when it was stored whole, else the reason. */
export async function storeProblem(
  lines: Problems,
  record: ProblemRecord,
  log?: string
): Promise<NotKept | undefined> {
  if ((await lines.estimatedDocumentCount()) >= MAX_LINES) {
    return "full";
  }
  const roomForLog =
    !log ||
    (await lines.countDocuments(
      { hasLog: true },
      { limit: MAX_ATTACHED_LOGS }
    )) < MAX_ATTACHED_LOGS;
  await lines.insertOne(
    toProblemLine(record, new Date(), roomForLog ? log : undefined)
  );
  return roomForLog ? undefined : "log_left_out";
}
