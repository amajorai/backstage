import type { MediaFacts } from "@backstage/social/check";
import type { Network, NetworkLimits } from "@backstage/social/networks";

/** What the account server sends about scheduled social posts. */
export type TargetStatus =
  | "cancelled"
  | "failed"
  | "posted"
  | "scheduled"
  | "sending"
  | "unknown";

export interface SocialAccount {
  /** When the login ends for good. Null when it renews itself. */
  endsAt: string | null;
  id: string;
  limits: NetworkLimits;
  name: string;
  network: Network;
  status: "expired" | "ok";
}

export interface SocialSetup {
  accounts: SocialAccount[];
  mastodonServers: string[];
  networks: Network[];
}

export interface SocialMedia extends MediaFacts {
  id: string;
  name: string;
}

export interface SocialTarget {
  accountId: string;
  dueAt: string;
  error: string | null;
  link: string | null;
  name: string;
  network: Network;
  postedAt: string | null;
  status: TargetStatus;
  text: string;
}

export interface SocialPost {
  alt: string;
  dueAt: string;
  id: string;
  media: SocialMedia | null;
  targets: SocialTarget[];
  text: string;
  version: number;
}

/** A post as the composer sends it. */
export interface PostBody {
  alt: string;
  dueAt: string;
  mediaId: string | null;
  targets: { accountId: string; text: string }[];
  text: string;
}
