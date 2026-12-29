import { invoke } from "@tauri-apps/api/core";
import pino from "pino";
import { appTrail } from "@/lib/app-trail";
import {
  createLogRelay,
  type LogLevel,
  type RelayLogEntry,
  serializeFields,
} from "@/lib/log-relay";
import { reportTelemetrySwitch, telemetryStatus } from "@/lib/telemetry-status";

const isDev = import.meta.env.DEV;

const _pino = pino({
  level: isDev ? "debug" : "info",
  transport: isDev
    ? {
        target: "pino-pretty",
        options: {
          colorize: true,
          ignore: "pid,hostname",
          translateTime: "SYS:standard",
        },
      }
    : undefined,
});

// Axiom is reached only through Rust, which holds the token and the dataset
// (`log_ingest`). Builds without them, and the page outside the app, send
// nothing.
async function sendToAxiom(entries: RelayLogEntry[]): Promise<void> {
  if (!(await telemetryStatus()).logging) {
    return;
  }
  await invoke("log_ingest", { entries });
}

const relay = createLogRelay({ send: sendToAxiom });

let _loggingEnabled = true;

export function setAxiomLoggingEnabled(enabled: boolean) {
  _loggingEnabled = enabled;
  reportTelemetrySwitch("logging", enabled);
}

export function logToAxiom(
  level: LogLevel,
  message: string,
  data?: Record<string, unknown>
) {
  if (!_loggingEnabled) {
    return;
  }
  relay.add(level, message, data ?? {});
}

function makeMethod(level: LogLevel) {
  return (...args: unknown[]) => {
    (_pino[level] as (...a: unknown[]) => void)(...args);
    if (typeof args[0] === "string") {
      appTrail.noteLog(level, args[0]);
      logToAxiom(level, args[0]);
    } else if (typeof args[0] === "object" && args[0] !== null) {
      const message = typeof args[1] === "string" ? args[1] : "";
      const fields = serializeFields(args[0] as Record<string, unknown>);
      // In memory only, for a report the user may send later.
      appTrail.noteLog(level, message, fields);
      logToAxiom(level, message, fields);
    }
  };
}

export const logger = {
  debug: makeMethod("debug"),
  info: makeMethod("info"),
  warn: makeMethod("warn"),
  error: makeMethod("error"),
};
