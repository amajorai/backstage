"use client";

import { PostHogPageView } from "@posthog/next";
import { PostHogProvider } from "posthog-js/react";
import { Suspense } from "react";
import { posthog } from "@/lib/posthog";

/** Counts the pages this visit opens. It shows nothing. */
export function PostHogTracker() {
  return (
    <PostHogProvider client={posthog}>
      <Suspense fallback={null}>
        <PostHogPageView />
      </Suspense>
    </PostHogProvider>
  );
}
