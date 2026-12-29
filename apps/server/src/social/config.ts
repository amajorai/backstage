import { NETWORKS, type Network } from "@backstage/social/networks";

const HEX_KEY = /^[0-9a-f]{64}$/i;
const GIGABYTE = 1_000_000_000;
const DEFAULT_STORAGE_GB = 10;

export interface OAuthApp {
  id: string;
  secret: string;
}

export interface SocialConfig {
  blueskyService: string | null;
  /** The 32-byte key the linked accounts are encrypted with. */
  key: Buffer;
  linkedin: OAuthApp | null;
  mastodonServers: string[];
  networks: Network[];
  /** The site people use, where the networks send them back to. */
  siteOrigin: string;
  storageBytes: number;
  x: OAuthApp | null;
}

export interface SocialSettings {
  CORS_ORIGIN: string;
  NODE_ENV?: string;
  SOCIAL_BLUESKY_SERVICE?: string;
  SOCIAL_LINKEDIN_CLIENT_ID?: string;
  SOCIAL_LINKEDIN_CLIENT_SECRET?: string;
  SOCIAL_MASTODON_SERVERS?: string;
  SOCIAL_STORAGE_GB?: number;
  SOCIAL_TOKEN_KEY?: string;
  SOCIAL_X_CLIENT_ID?: string;
  SOCIAL_X_CLIENT_SECRET?: string;
}

function readKey(value: string): Buffer | null {
  const key = HEX_KEY.test(value)
    ? Buffer.from(value, "hex")
    : Buffer.from(value, "base64");
  return key.length === 32 ? key : null;
}

/** An address down to its origin. Plain http only counts outside production. */
function readOrigin(value: string, production: boolean): string | null {
  const text = value.includes("://") ? value : `https://${value}`;
  if (!URL.canParse(text)) {
    return null;
  }
  const url = new URL(text);
  const safe =
    url.protocol === "https:" || (url.protocol === "http:" && !production);
  return safe ? url.origin : null;
}

function readApp(id?: string, secret?: string): OAuthApp | null {
  return id && secret ? { id, secret } : null;
}

/**
 * The settings of scheduled social posts, or null when the feature is off: no
 * key, or no network that can work. A network counts only when everything it
 * needs is set, so the site never offers one that cannot post.
 */
export function readSocialConfig(
  settings: SocialSettings
): SocialConfig | null {
  if (!settings.SOCIAL_TOKEN_KEY) {
    return null;
  }
  const key = readKey(settings.SOCIAL_TOKEN_KEY);
  if (!key) {
    console.error(
      "SOCIAL_TOKEN_KEY is not 32 bytes in base64 or hex. Scheduled social posts are off."
    );
    return null;
  }
  const production = settings.NODE_ENV === "production";
  const blueskyService = settings.SOCIAL_BLUESKY_SERVICE
    ? readOrigin(settings.SOCIAL_BLUESKY_SERVICE, production)
    : null;
  const mastodonServers = (settings.SOCIAL_MASTODON_SERVERS ?? "")
    .split(",")
    .map((server) => server.trim())
    .filter(Boolean)
    .map((server) => readOrigin(server, production))
    .filter((server) => server !== null);
  const x = readApp(
    settings.SOCIAL_X_CLIENT_ID,
    settings.SOCIAL_X_CLIENT_SECRET
  );
  const linkedin = readApp(
    settings.SOCIAL_LINKEDIN_CLIENT_ID,
    settings.SOCIAL_LINKEDIN_CLIENT_SECRET
  );
  const works: Record<Network, boolean> = {
    bluesky: blueskyService !== null,
    mastodon: mastodonServers.length > 0,
    x: x !== null,
    linkedin: linkedin !== null,
  };
  const networks = NETWORKS.filter((network) => works[network]);
  if (networks.length === 0) {
    return null;
  }
  return {
    blueskyService,
    key,
    linkedin,
    mastodonServers: [...new Set(mastodonServers)],
    networks,
    siteOrigin: new URL(settings.CORS_ORIGIN).origin,
    storageBytes: (settings.SOCIAL_STORAGE_GB ?? DEFAULT_STORAGE_GB) * GIGABYTE,
    x,
  };
}
