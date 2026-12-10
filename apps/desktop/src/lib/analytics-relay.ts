// posthog-js builds every event as before, then hands it to Rust instead of
// sending it (`analytics_capture`, `src-tauri/src/telemetry/posthog.rs`).
// Rust checks the shape, puts in the project key from the build and posts it
// to the PostHog host from the build. The page has no key and no host, and
// the window's CSP has no PostHog host.

import type { CaptureResult } from "posthog-js";

/** The fields Rust accepts, nothing else (`CaptureEvent`). */
export interface RelayEvent {
  uuid: string;
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
  timestamp?: string;
}

export type SendEvent = (event: RelayEvent) => Promise<unknown>;

/** The token posthog-js is started with. Rust replaces it with the key. */
export const RELAY_TOKEN = "backstage-relay";

/** Storage name of the PostHog state (distinct id), not tied to a key. */
export const PERSISTENCE_NAME = "backstage";

/** Where posthog-js kept its state when it was started with the key. */
const KEYED_STORAGE = /^ph_phc_[A-Za-z0-9]+_posthog$/;

export function toRelayEvent(result: CaptureResult): RelayEvent {
  const event: RelayEvent = {
    uuid: result.uuid,
    event: result.event,
    properties: result.properties,
  };
  if (result.$set) {
    event.$set = result.$set;
  }
  if (result.$set_once) {
    event.$set_once = result.$set_once;
  }
  if (result.timestamp) {
    event.timestamp = result.timestamp.toISOString();
  }
  return event;
}

/**
 * The `before_send` hook: every event goes to `send` and none is sent by
 * posthog-js itself. A failed send loses only that event.
 */
export function relayBeforeSend(send: SendEvent) {
  return (result: CaptureResult | null): null => {
    if (result) {
      send(toRelayEvent(result)).catch(() => undefined);
    }
    return null;
  };
}

/**
 * Keeps the distinct id of an install that ran a version before 2.0.11:
 * posthog-js stored its state under a name made from the key, which the page
 * no longer has. The old entry is copied once to the new name.
 */
export function migratePersistence(storage: Storage): void {
  const target = `ph_${PERSISTENCE_NAME}`;
  if (storage.getItem(target) !== null) {
    return;
  }
  for (let index = 0; index < storage.length; index++) {
    const name = storage.key(index);
    const value = name && KEYED_STORAGE.test(name) && storage.getItem(name);
    if (value) {
      storage.setItem(target, value);
      return;
    }
  }
}
