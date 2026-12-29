// What the app did lately, for a problem report: the last steps and the end
// of the app log. Kept in memory only, and gone when the app closes. Secrets,
// email addresses and file paths are taken out before a line is kept, so
// neither this list nor a report ever holds them.

import type { LogLevel } from "@/lib/log-relay";
import { redactPrivate } from "@/lib/redact";

/** The most steps and characters a report takes (`desktop-report.ts` on the site). */
const MAX_STEPS = 30;
const MAX_STEP = 200;
const MAX_LINES = 500;
const MAX_LINE = 800;
/** The end of the log a report carries, in characters. */
export const MAX_LOG = 48_000;
/** Redaction reads at most this much of one line. */
const MAX_READ = 8000;

// A JSON error quotes the text it could not read, which is file contents.
const CHROMIUM_JSON =
  /(Unexpected token [\s\S]{1,8}?, )[\s\S]*?( is not valid JSON)/g;
const WEBKIT_JSON =
  /(JSON Parse error: Unexpected identifier )\\?"[^"\\]*\\?"/g;

/** `text` without secrets, addresses, paths and quoted file contents. */
export function cleanText(text: string, max: number): string {
  return redactPrivate(
    text
      .slice(0, MAX_READ)
      .replace(CHROMIUM_JSON, "$1[text]$2")
      .replace(WEBKIT_JSON, "$1[text]")
  ).slice(0, max);
}

/** The fields of a log call as text; an Error keeps its message and stack. */
function fieldsText(fields: Record<string, unknown>): string {
  try {
    return JSON.stringify(fields, (_key, value: unknown) =>
      value instanceof Error
        ? { message: value.message, stack: value.stack }
        : value
    );
  } catch {
    return "[fields that are not JSON]";
  }
}

export interface AppTrail {
  /** The end of the app log, oldest line first, as whole lines. */
  log: (max?: number) => string;
  noteLog: (
    level: LogLevel,
    message: string,
    fields?: Record<string, unknown>
  ) => void;
  /** The page of the app now on screen. */
  notePage: (page: string) => void;
  page: () => string | undefined;
  steps: () => string[];
}

export function createAppTrail(now: () => Date = () => new Date()): AppTrail {
  let lines: string[] = [];
  let steps: string[] = [];
  let current: string | undefined;

  const step = (text: string): void => {
    const time = now().toISOString().slice(11, 19);
    steps = [...steps, `${time} ${text}`.slice(0, MAX_STEP)].slice(-MAX_STEPS);
  };

  return {
    log(max = MAX_LOG) {
      let first = lines.length;
      let length = 0;
      while (first > 0) {
        length += (lines[first - 1]?.length ?? 0) + 1;
        if (length > max) {
          break;
        }
        first -= 1;
      }
      return lines.slice(first).join("\n");
    },
    noteLog(level, message, fields) {
      if (level === "debug") {
        return;
      }
      const text = cleanText(message, MAX_STEP);
      step(level === "info" ? text : `${level}: ${text}`);
      const extra = fields ? ` ${cleanText(fieldsText(fields), MAX_LINE)}` : "";
      const line = `${now().toISOString()} ${level} ${text}${extra}`;
      lines = [...lines, line].slice(-MAX_LINES);
    },
    notePage(page) {
      if (page !== current) {
        current = page;
        step(`opened ${page}`);
      }
    },
    page: () => current,
    steps: () => steps,
  };
}

/** The trail of this window. */
export const appTrail = createAppTrail();
