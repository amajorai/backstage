import { env } from "@backstage/env/web";
import { headers } from "next/headers";
import type { SocialPost, SocialSetup } from "./types";

const PATIENCE = 15_000;

/**
 * What the account server says about social posts for this visitor: the
 * setup, that the feature is off, that their email is not verified yet, or
 * nothing at all.
 */
export type SocialLookup = SocialSetup | "off" | "unavailable" | "unverified";

/** Asks the account server as the visitor, from a page on the server. */
async function askAsVisitor(path: string): Promise<Response> {
  const cookie = (await headers()).get("cookie");
  return await fetch(`${env.NEXT_PUBLIC_SERVER_URL}/api/social${path}`, {
    cache: "no-store",
    headers: cookie ? { cookie } : {},
    signal: AbortSignal.timeout(PATIENCE),
  });
}

export async function lookUpSocial(): Promise<SocialLookup> {
  try {
    const response = await askAsVisitor("");
    if (response.status === 401) {
      return "unverified";
    }
    if (!response.ok) {
      return "unavailable";
    }
    const body = (await response.json()) as SocialSetup & { enabled: boolean };
    return body.enabled ? body : "off";
  } catch {
    return "unavailable";
  }
}

export async function lookUpPost(
  id: string
): Promise<SocialPost | "missing" | "unavailable"> {
  try {
    const response = await askAsVisitor(`/posts/${encodeURIComponent(id)}`);
    if (response.status === 404) {
      return "missing";
    }
    return response.ok
      ? ((await response.json()) as SocialPost)
      : "unavailable";
  } catch {
    return "unavailable";
  }
}
