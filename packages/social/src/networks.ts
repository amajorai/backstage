/** The networks Backstage can post to, in the order the site lists them. */
export const NETWORKS = ["bluesky", "mastodon", "x", "linkedin"] as const;

export type Network = (typeof NETWORKS)[number];

export const NETWORK_NAMES: Record<Network, string> = {
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  x: "X",
  linkedin: "LinkedIn",
};

/** What one network takes in one post. A missing number means no limit here. */
export interface NetworkLimits {
  altCharacters: number;
  /** Counted the way the network counts, see count.ts. */
  characters: number;
  imageBytes?: number;
  imagePixels?: number;
  /** The caption in UTF-8. */
  textBytes?: number;
  videoBytes: number;
  videoMinBytes?: number;
  videoMinSeconds?: number;
  videoSeconds?: number;
}

/** The largest picture or video Backstage itself keeps for a post. */
export const MEDIA_MAX_BYTES = 100_000_000;

/**
 * The published limits of each network. A Mastodon server sets its own; those
 * are read when the account is linked and take the place of these.
 */
export const NETWORK_LIMITS: Record<Network, NetworkLimits> = {
  bluesky: {
    altCharacters: 2000,
    characters: 300,
    imageBytes: 2_000_000,
    textBytes: 3000,
    videoBytes: MEDIA_MAX_BYTES,
    videoSeconds: 180,
  },
  mastodon: {
    altCharacters: 1500,
    characters: 500,
    imageBytes: 16_777_216,
    videoBytes: 103_809_024,
  },
  x: {
    altCharacters: 1000,
    characters: 280,
    imageBytes: 5_000_000,
    videoBytes: 512_000_000,
    videoSeconds: 140,
  },
  linkedin: {
    altCharacters: 4086,
    characters: 3000,
    imagePixels: 36_152_320,
    videoBytes: 500_000_000,
    videoMinBytes: 75_000,
    videoMinSeconds: 3,
    videoSeconds: 1800,
  },
};

export function isNetwork(value: unknown): value is Network {
  return NETWORKS.includes(value as Network);
}
