// Whether this build sends analytics and logs at all. Rust holds the keys
// and the hosts (`src-tauri/src/telemetry`); the page only learns whether
// each one is configured, so it can skip loading the clients when not.

import { invoke } from "@tauri-apps/api/core";

export interface TelemetryStatus {
  analytics: boolean;
  logging: boolean;
}

const OFF: TelemetryStatus = { analytics: false, logging: false };

let status: Promise<TelemetryStatus> | null = null;

const inTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type TelemetryKind = "analytics" | "logging";

/**
 * Tells Rust the user's switch for `kind`. Rust sends nothing of a kind that
 * is off (`telemetry_set_enabled`, `src-tauri/src/telemetry/gate.rs`).
 */
export function reportTelemetrySwitch(
  kind: TelemetryKind,
  enabled: boolean
): void {
  if (inTauri()) {
    invoke("telemetry_set_enabled", { kind, enabled }).catch(() => undefined);
  }
}

/** Asked once per session; off outside the app or when Rust cannot say. */
export function telemetryStatus(): Promise<TelemetryStatus> {
  if (!status) {
    status = inTauri()
      ? invoke<TelemetryStatus>("telemetry_status").then(
          (answer) => ({
            analytics: answer?.analytics === true,
            logging: answer?.logging === true,
          }),
          () => OFF
        )
      : Promise.resolve(OFF);
  }
  return status;
}
