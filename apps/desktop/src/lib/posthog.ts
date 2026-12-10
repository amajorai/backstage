import type { PostHog } from "posthog-js";

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ??
  "https://us.i.posthog.com";

// posthog-js is loaded after the first render instead of in the startup
// bundle. Calls made before it finishes loading are no-ops, matching the old
// behaviour before `init` ran.
let client: PostHog | null = null;
let loading: Promise<PostHog> | null = null;
let wantEnabled = false;

function loadClient(): Promise<PostHog> {
  loading ??= import("posthog-js").then((mod) => mod.default);
  return loading;
}

export function initPostHog(enabled: boolean) {
  if (!KEY) {
    return;
  }
  wantEnabled = enabled;

  if (client) {
    setAnalyticsCaptureEnabled(enabled);
    return;
  }

  loadClient().then((posthog) => {
    if (!posthog.__loaded) {
      posthog.init(KEY, {
        api_host: HOST,
        capture_pageview: false,
        capture_pageleave: true,
        disable_session_recording: true,
        // The CSP allows no remote scripts; PostHog must not try to load any.
        disable_external_dependency_loading: true,
        persistence: "localStorage+cookie",
        opt_out_capturing_by_default: !wantEnabled,
      });
    } else if (wantEnabled) {
      posthog.opt_in_capturing();
    } else {
      posthog.opt_out_capturing();
    }
    client = posthog;
  });
}

export function setAnalyticsCaptureEnabled(enabled: boolean) {
  wantEnabled = enabled;
  if (!(KEY && client?.__loaded)) {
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
