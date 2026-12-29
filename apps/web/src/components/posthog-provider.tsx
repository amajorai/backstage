"use client";

import { useOnDemand } from "@/lib/use-on-demand";

const loadTracker = () =>
  import("./posthog-tracker").then((m) => m.PostHogTracker);

/**
 * Product analytics for the account pages. The page never waits for them:
 * their code comes once it has loaded and gone quiet, and then counts the
 * page that is open.
 */
export function PostHogProvider({ children }: { children: React.ReactNode }) {
  const [Tracker] = useOnDemand(
    loadTracker,
    Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY)
  );

  return (
    <>
      {Tracker ? <Tracker /> : null}
      {children}
    </>
  );
}
