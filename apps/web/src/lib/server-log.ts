import { BUILD_ID } from "./build-id";

/**
 * One JSON line per event on the server's output, which Vercel keeps as the
 * function's log. Every line names the build and the full commit, so a
 * version a visitor copied leads to the code that ran. When the server has
 * an Axiom token, the same line also goes to Axiom, next to the traces and
 * the account server's logs, where it is kept longer than Vercel keeps logs.
 */

type Level = "info" | "warn" | "error";

export type LogRecord = Record<string, unknown> & {
  event: string;
  level: Level;
  time: string;
};

/** The commit the running deploy was built from, when known. */
export function deployedCommit(): string | undefined {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  return commit && commit.length > 0 ? commit.slice(0, 40) : undefined;
}

/** Writes one line and returns it, for sendToAxiom. */
export function logLine(
  level: Level,
  event: string,
  fields: Record<string, unknown>
): LogRecord {
  const record: LogRecord = {
    time: new Date().toISOString(),
    level,
    event,
    service: "backstage-web",
    build: BUILD_ID,
    commit: deployedCommit(),
    ...fields,
  };
  const line = JSON.stringify(record);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
  return record;
}

/**
 * Sends a line to Axiom's ingest API, into the logs dataset the account
 * server uses (AXIOM_LOGS_DATASET, else AXIOM_DATASET). Does nothing without
 * a token, and never throws: the Vercel log already has the line.
 */
export async function sendToAxiom(record: LogRecord): Promise<void> {
  const token = process.env.AXIOM_TOKEN;
  const dataset = process.env.AXIOM_LOGS_DATASET ?? process.env.AXIOM_DATASET;
  const domain = process.env.AXIOM_DOMAIN ?? "api.axiom.co";
  if (!(token && dataset)) {
    return;
  }
  try {
    const response = await fetch(
      `https://${domain}/v1/datasets/${encodeURIComponent(dataset)}/ingest`,
      {
        body: JSON.stringify([{ ...record, _time: record.time }]),
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!response.ok) {
      console.warn(
        JSON.stringify({
          event: "axiom_ingest_failed",
          status: response.status,
        })
      );
    }
  } catch {
    // The Vercel log has the line.
  }
}

/** A fixed window count per key, kept in memory (per function instance). */
export function windowLimiter(limit: number, windowMs: number) {
  const seen = new Map<string, { count: number; resetAt: number }>();
  return (key: string, now = Date.now()): boolean => {
    if (seen.size > 5000) {
      for (const [k, v] of seen) {
        if (v.resetAt <= now) {
          seen.delete(k);
        }
      }
    }
    const entry = seen.get(key);
    if (!entry || entry.resetAt <= now) {
      seen.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
