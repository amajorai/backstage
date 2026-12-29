import client from "posthog-js";
import { getAnalyticsEnabled } from "./analytics-prefs";

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

if (typeof window !== "undefined" && key && !client.__loaded) {
  client.init(key, {
    api_host: host,
    capture_pageview: false,
    capture_pageleave: true,
    disable_session_recording: true,
    persistence: "localStorage+cookie",
    opt_out_capturing_by_default: !getAnalyticsEnabled(),
  });
}

/** PostHog, started. 60 KB: import it on demand, never with a page. */
export const posthog = client;
