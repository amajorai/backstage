import { invoke } from "@tauri-apps/api/core";
import type { PostHog } from "posthog-js";
import {
  migratePersistence,
  PERSISTENCE_NAME,
  RELAY_TOKEN,
  type RelayEvent,
  relayBeforeSend,
} from "@/lib/analytics-relay";
import { reportTelemetrySwitch, telemetryStatus } from "@/lib/telemetry-status";

// posthog-js is loaded after the first render instead of in the startup
// bundle, and only when this build has an analytics key (in Rust). Calls made
// before it finishes loading are no-ops, matching the old behaviour before
// `init` ran. Events leave through Rust (`analytics-relay.ts`).
let client: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;
let wantEnabled = false;

const sendEvent = (event: RelayEvent) => invoke("analytics_capture", { event });

function loadClient(): Promise<PostHog | null> {
  loading ??= telemetryStatus().then(async (status) =>
    status.analytics ? (await import("posthog-js")).default : null
  );
  return loading;
}

export function initPostHog(enabled: boolean) {
  wantEnabled = enabled;
  reportTelemetrySwitch("analytics", enabled);

  if (client) {
    setAnalyticsCaptureEnabled(enabled);
    return;
  }

  loadClient()
    .then((posthog) => {
      if (!posthog) {
        return;
      }
      if (posthog.__loaded) {
        if (wantEnabled) {
          posthog.opt_in_capturing();
        } else {
          posthog.opt_out_capturing();
        }
      } else {
        migratePersistence(window.localStorage);
        posthog.init(RELAY_TOKEN, {
          capture_pageview: false,
          capture_pageleave: true,
          disable_session_recording: true,
          // The CSP allows no remote scripts; PostHog must not try to load any.
          disable_external_dependency_loading: true,
          // Only events leave the app (through Rust): no flags, remote
          // config, surveys or other requests of posthog-js's own.
          advanced_disable_flags: true,
          disable_surveys: true,
          disable_web_experiments: true,
          disable_product_tours: true,
          disable_conversations: true,
          persistence: "localStorage+cookie",
          persistence_name: PERSISTENCE_NAME,
          opt_out_capturing_by_default: !wantEnabled,
          before_send: relayBeforeSend(sendEvent),
        });
      }
      client = posthog;
    })
    .catch(() => undefined);
}

export function setAnalyticsCaptureEnabled(enabled: boolean) {
  wantEnabled = enabled;
  if (!client?.__loaded) {
    return;
  }
  if (enabled) {
    client.opt_in_capturing();
  } else {
    client.opt_out_capturing();
  }
}

export function trackPage(page: string) {
  if (!client?.__loaded) {
    return;
  }
  client.capture("$pageview", { page });
}

export function trackEvent(
  event: string,
  properties?: Record<string, unknown>
) {
  if (!client?.__loaded) {
    return;
  }
  client.capture(event, properties);
}
