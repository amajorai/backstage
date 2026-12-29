import type { NetworkLimits } from "@backstage/social/networks";
import type { AccountDoc, MediaDoc, PostTarget, Social } from "../store.js";

/** What opens an account. Only ever stored encrypted. */
export interface Tokens {
  access: string;
  refresh?: string;
}

export interface Login {
  /** When the access token ends. Null when it does not. */
  expiresAt: Date | null;
  /** When to renew even without a post. Null when that is not needed. */
  renewAt: Date | null;
  tokens: Tokens;
}

/** An account that somebody just linked. */
export interface LinkedAccount extends Login {
  externalId: string;
  limits: NetworkLimits;
  name: string;
  server: string;
}

export interface Delivery {
  account: AccountDoc;
  alt: string;
  media: { bytes: Uint8Array<ArrayBuffer>; doc: MediaDoc } | null;
  signal: AbortSignal;
  target: PostTarget;
  tokens: Tokens;
}

export interface Published {
  link: string | null;
}

export interface Adapter {
  /**
   * Uploads the picture or video and builds the post. Nothing is public until
   * the function it returns runs; that one makes the post, in one request.
   */
  prepare: (
    social: Social,
    delivery: Delivery
  ) => Promise<() => Promise<Published>>;
  /** Trades the login for a fresh one. Missing where a login cannot renew. */
  renew?: (
    social: Social,
    account: AccountDoc,
    tokens: Tokens
  ) => Promise<Login>;
  /** Tells the network to forget the login. */
  revoke?: (
    social: Social,
    account: AccountDoc,
    tokens: Tokens
  ) => Promise<unknown>;
}

/** A network that people link by signing in on its own page. */
export interface SignIn {
  /** Trades the code the network sent back for the account. */
  finish: (
    social: Social,
    input: { code: string; server: string; verifier: string }
  ) => Promise<LinkedAccount>;
  /** The page to send the person to. */
  start: (
    social: Social,
    input: { server: string; state: string; verifier: string }
  ) => Promise<string>;
}
