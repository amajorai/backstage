import type { MediaFacts } from "@backstage/social/check";
import type { Network, NetworkLimits } from "@backstage/social/networks";
import type { Collection, Db } from "mongodb";
import type { SocialConfig } from "./config.js";

export type TargetStatus =
  | "scheduled"
  | "sending"
  | "posted"
  | "failed"
  | "unknown"
  | "cancelled";

/** One account a post goes to. Each goes out, fails or is stopped by itself. */
export interface PostTarget {
  accountId: string;
  /** Names the worker that holds this target. Null once somebody took it back. */
  claimId: string | null;
  /** When the server tries next. The post's own time until something fails. */
  dueAt: Date;
  error: string | null;
  /** Stays the same over every try, so a network can tell a repeat. */
  key: string;
  leaseUntil: Date | null;
  link: string | null;
  /** The account's name when the post was written. */
  name: string;
  network: Network;
  /** Nothing is public in "preparing"; from "publishing" on it may be. */
  phase: "preparing" | "publishing" | null;
  postedAt: Date | null;
  status: TargetStatus;
  text: string;
  tries: number;
}

export interface PostDoc {
  /** Made by the composer, so pressing Schedule twice makes one post. */
  _id: string;
  alt: string;
  createdAt: Date;
  dueAt: Date;
  mediaId: string | null;
  targets: PostTarget[];
  /** The shared caption, for accounts without one of their own. */
  text: string;
  updatedAt: Date;
  userId: string;
  /** Goes up on every change, so an edit never overwrites a send. */
  version: number;
}

export interface AccountDoc {
  _id: string;
  createdAt: Date;
  /** When the access token ends. Null when it does not. */
  expiresAt: Date | null;
  /** The account's own id at the network. */
  externalId: string;
  /** Set while one server renews the token, so no other one does. */
  lockUntil: Date | null;
  limits: NetworkLimits;
  /** The handle, such as @name.bsky.social. */
  name: string;
  network: Network;
  /** When to renew the login even without a post, so it does not run out. */
  renewAt: Date | null;
  /** The tokens, encrypted (seal.ts). Never leaves the server. */
  secret: string;
  server: string;
  status: "ok" | "expired";
  userId: string;
}

export interface MediaDoc extends MediaFacts {
  _id: string;
  /** When to look next whether a post still needs this file. */
  checkAt: Date;
  chunks: number;
  createdAt: Date;
  name: string;
  /** False until every part arrived and the file was read. */
  ready: boolean;
  type: "image/jpeg" | "image/png" | "video/mp4";
  userId: string;
}

export interface ChunkDoc {
  /** `<media id>:<number>` */
  _id: string;
  data: Uint8Array;
  mediaId: string;
}

/** A link in progress: who started it, until the network sends them back. */
export interface LinkDoc {
  _id: string;
  expiresAt: Date;
  network: Network;
  secret: string;
  server: string;
  userId: string;
}

/** Backstage's own registration at one Mastodon server. */
export interface AppDoc {
  _id: string;
  secret: string;
}

export interface RateDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

export interface Social {
  accounts: Collection<AccountDoc>;
  apps: Collection<AppDoc>;
  chunks: Collection<ChunkDoc>;
  config: SocialConfig;
  fetch: typeof fetch;
  links: Collection<LinkDoc>;
  media: Collection<MediaDoc>;
  now: () => Date;
  posts: Collection<PostDoc>;
  rates: Collection<RateDoc>;
}

export function openSocial(
  db: Db,
  config: SocialConfig,
  options: { fetch?: typeof fetch; now?: () => Date } = {}
): Social {
  return {
    accounts: db.collection("social_accounts"),
    apps: db.collection("social_apps"),
    chunks: db.collection("social_media_chunks"),
    config,
    fetch: options.fetch ?? fetch,
    links: db.collection("social_links"),
    media: db.collection("social_media"),
    now: options.now ?? (() => new Date()),
    posts: db.collection("social_posts"),
    rates: db.collection("social_rates"),
  };
}

/** Makes the indexes. Safe to run on every start and by two servers at once. */
export async function prepareSocial(social: Social) {
  await Promise.all([
    social.accounts.createIndex(
      { userId: 1, network: 1, externalId: 1 },
      { unique: true }
    ),
    social.posts.createIndex({ userId: 1, dueAt: 1 }),
    social.posts.createIndex({ "targets.status": 1, "targets.dueAt": 1 }),
    social.posts.createIndex({ mediaId: 1 }),
    social.media.createIndex({ userId: 1 }),
    social.media.createIndex({ checkAt: 1 }),
    social.chunks.createIndex({ mediaId: 1 }),
    social.links.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    social.rates.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
}

/** Whether the database refused an insert because the id or key exists. */
export function isDuplicate(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11_000
  );
}
