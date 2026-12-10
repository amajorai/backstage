// App logs for Axiom, sent through Rust (`log_ingest`,
// `src-tauri/src/telemetry/axiom.rs`). Rust adds the dataset and the token
// from the build; the page has neither, and the window's CSP has no Axiom
// host. Entries are batched like the Axiom client did: sent after a short
// wait, or at once when a batch is full.

export type LogLevel = "debug" | "info" | "warn" | "error";

/** One entry as Rust accepts it (`LogEntry`), nothing else. */
export interface RelayLogEntry {
  level: LogLevel;
  message: string;
  fields: Record<string, unknown>;
  /** ISO 8601. */
  time: string;
}

/** Most entries one `log_ingest` call takes (as in `axiom.rs`). */
export const MAX_BATCH = 100;
/** Entries kept while sends fail or wait; older ones are dropped first. */
export const MAX_QUEUED = 1000;
const FLUSH_DELAY_MS = 1000;

export interface LogRelayOptions {
  send: (entries: RelayLogEntry[]) => Promise<unknown>;
  schedule?: (run: () => void, ms: number) => unknown;
  now?: () => Date;
}

export interface LogRelay {
  add: (
    level: LogLevel,
    message: string,
    fields?: Record<string, unknown>
  ) => void;
  flush: () => Promise<void>;
}

export function createLogRelay({
  send,
  schedule = (run, ms) => setTimeout(run, ms),
  now = () => new Date(),
}: LogRelayOptions): LogRelay {
  let queue: RelayLogEntry[] = [];
  let scheduled = false;

  const flush = async (): Promise<void> => {
    scheduled = false;
    while (queue.length > 0) {
      const batch = queue.slice(0, MAX_BATCH);
      queue = queue.slice(MAX_BATCH);
      try {
        await send(batch);
      } catch {
        // A failed batch is lost: logging must never break or slow the app.
      }
    }
  };

  const add: LogRelay["add"] = (level, message, fields = {}) => {
    queue.push({ level, message, fields, time: now().toISOString() });
    if (queue.length > MAX_QUEUED) {
      queue = queue.slice(queue.length - MAX_QUEUED);
    }
    if (queue.length >= MAX_BATCH) {
      flush().catch(() => undefined);
      return;
    }
    if (!scheduled) {
      scheduled = true;
      schedule(() => {
        flush().catch(() => undefined);
      }, FLUSH_DELAY_MS);
    }
  };

  return { add, flush };
}

/** Error objects as plain fields (JSON drops their message and stack). */
export function serializeFields(
  data: Record<string, unknown>
): Record<string, unknown> {
  if (data.err instanceof Error) {
    return {
      ...data,
      err: {
        message: data.err.message,
        stack: data.err.stack,
        name: data.err.name,
      },
    };
  }
  return data;
}
