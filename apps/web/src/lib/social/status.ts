import type { SocialPost, TargetStatus } from "./types";

/** The words for each state, the same on every page. */
export const STATUS_WORDS: Record<TargetStatus, string> = {
  cancelled: "Cancelled",
  failed: "Not posted",
  posted: "Posted",
  scheduled: "Scheduled",
  sending: "Posting now",
  unknown: "Not sure",
};

/** What a post with several accounts shows first: what needs a person. */
const FIRST: readonly TargetStatus[] = [
  "unknown",
  "failed",
  "sending",
  "scheduled",
  "posted",
  "cancelled",
];

export const FILTERS = ["all", "scheduled", "posted", "failed"] as const;

export type Filter = (typeof FILTERS)[number];

const SHOWN: Record<Filter, readonly TargetStatus[]> = {
  all: FIRST,
  failed: ["failed", "unknown"],
  posted: ["posted"],
  scheduled: ["scheduled", "sending"],
};

const MINUTE = 60_000;

function hasAny(post: SocialPost, statuses: readonly TargetStatus[]): boolean {
  return post.targets.some((target) => statuses.includes(target.status));
}

export function postStatus(post: SocialPost): TargetStatus {
  return FIRST.find((status) => hasAny(post, [status])) ?? "cancelled";
}

export function matchesFilter(post: SocialPost, filter: Filter): boolean {
  return hasAny(post, SHOWN[filter]);
}

/** Some of it still has to go out. */
export function isWaiting(post: SocialPost): boolean {
  return hasAny(post, SHOWN.scheduled);
}

/** The server takes changes until the first account has it, or may have it. */
export function canEdit(post: SocialPost): boolean {
  return !hasAny(post, ["posted", "sending", "unknown"]);
}

export function canCancel(post: SocialPost): boolean {
  return hasAny(post, ["scheduled"]);
}

/** It goes out about now, so what the page shows is soon out of date. */
export function isMoving(post: SocialPost, now: Date): boolean {
  return post.targets.some(
    (target) =>
      target.status === "sending" ||
      (target.status === "scheduled" &&
        new Date(target.dueAt).getTime() < now.getTime() + MINUTE)
  );
}

/** Puts newer copies of posts in the list. An older copy never wins. */
export function mergePosts(
  posts: readonly SocialPost[],
  fresh: readonly SocialPost[]
): SocialPost[] {
  const byId = new Map(posts.map((post) => [post.id, post]));
  for (const post of fresh) {
    const known = byId.get(post.id);
    if (!known || known.version <= post.version) {
      byId.set(post.id, post);
    }
  }
  return [...byId.values()].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}
