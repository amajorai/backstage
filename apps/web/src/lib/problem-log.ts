import { ACCOUNT_SERVER_ORIGIN } from "./account-server";
import type { LogRecord } from "./server-log";

/**
 * Error lines are kept for 30 days in the account server's database, so a
 * problem can be found by the error id a person sent, the request id, the
 * account id or the time (apps/server/src/find-problem.ts). Vercel's own log
 * forgets within hours, and the site has no database of its own.
 */

const WAIT_MS = 4000;

/** The account server's reasons, and those of the way to it. */
const REASONS = ["busy", "failed", "full", "log_left_out", "too_slow"] as const;

/**
 * Why a line was not stored whole. The answer to a desktop report has it too,
 * so it never says more than this.
 */
export type NotKept = (typeof REASONS)[number];

async function handOver(
  record: LogRecord,
  log?: string
): Promise<{ detail?: unknown; reason?: NotKept }> {
  try {
    const response = await fetch(`${ACCOUNT_SERVER_ORIGIN}/api/problems`, {
      body: JSON.stringify({ log, record }),
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS),
    });
    const answer = (await response.json().catch(() => null)) as {
      kept?: unknown;
      notKept?: unknown;
    } | null;
    if (response.ok && answer?.kept === true) {
      return {};
    }
    return {
      detail: response.status,
      reason: REASONS.find((known) => known === answer?.notKept) ?? "failed",
    };
  } catch (error) {
    const { name } = (error ?? {}) as { name?: unknown };
    return {
      detail: name,
      reason: name === "TimeoutError" ? "too_slow" : "failed",
    };
  }
}

/**
 * Keeps a line. Undefined when it was stored whole, else the reason. Never
 * throws and never waits long: the server's own output already has the line.
 */
export async function keepProblem(
  record: LogRecord,
  log?: string
): Promise<NotKept | undefined> {
  const { detail, reason } = await handOver(record, log);
  if (reason) {
    console.warn(
      JSON.stringify({
        event: "problem_log_not_kept",
        detail,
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
