import type { Network } from "@backstage/social/networks";
import type { Adapter, SignIn } from "./adapter.js";
import { bluesky } from "./bluesky.js";
import { linkedin, linkedinSignIn } from "./linkedin.js";
import { mastodon, mastodonSignIn } from "./mastodon.js";
import { x, xSignIn } from "./x.js";

export const ADAPTERS: Record<Network, Adapter> = {
  bluesky,
  linkedin,
  mastodon,
  x,
};

/** Bluesky has no page of its own here: people type an app password. */
export const SIGN_INS: Record<Exclude<Network, "bluesky">, SignIn> = {
  linkedin: linkedinSignIn,
  mastodon: mastodonSignIn,
  x: xSignIn,
};
