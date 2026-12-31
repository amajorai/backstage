import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";

const KEY_TEXT = /^[A-Za-z0-9_-]{43}$/;
/** What stands before the 32 bytes of an Ed25519 key in PKCS #8. */
const KEY_HEAD = Buffer.from("302e020100300506032b657004220420", "hex");
const REGION = /^[a-z0-9-]{1,20}$/;
const TOKEN_MIN = 32;

export interface Relay {
  region: string;
  url: string;
}

export interface TogetherConfig {
  /** Polar license key benefits that are Team plans. */
  benefitIds: string[];
  polarToken: string;
  publicKey: KeyObject;
  relays: Relay[];
  /** What a relay has to send. Null: no relay may ask. */
  relayToken: string | null;
  signingKey: KeyObject;
}

export interface TogetherSettings {
  POLAR_ACCESS_TOKEN?: string;
  TOGETHER_BENEFIT_IDS?: string;
  TOGETHER_RELAY_TOKEN?: string;
  TOGETHER_RELAYS?: string;
  TOGETHER_SIGNING_KEY?: string;
}

const readList = (value = "") =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

function readSigningKey(value: string): KeyObject | null {
  const seed = Buffer.from(value, "base64url");
  if (!KEY_TEXT.test(value) || seed.length !== 32) {
    return null;
  }
  return createPrivateKey({
    format: "der",
    key: Buffer.concat([KEY_HEAD, seed]),
    type: "pkcs8",
  });
}

/** `eu=https://relay-eu.example`. Only https: the app takes nothing else. */
function readRelay(item: string): Relay | null {
  const at = item.indexOf("=");
  const region = item.slice(0, Math.max(at, 0)).trim();
  const address = item.slice(at + 1).trim();
  if (!(REGION.test(region) && URL.canParse(address))) {
    return null;
  }
  const url = new URL(address);
  return url.protocol === "https:" ? { region, url: url.origin } : null;
}

function readRelays(value?: string): Relay[] {
  return readList(value).flatMap((item) => {
    const relay = readRelay(item);
    if (!relay) {
      console.error(
        "TOGETHER_RELAYS has an entry that is not region=https://address. It is left out."
      );
    }
    return relay ?? [];
  });
}

function readRelayToken(value?: string): string | null {
  if (value && value.length < TOKEN_MIN) {
    console.error(
      `TOGETHER_RELAY_TOKEN is shorter than ${TOKEN_MIN} characters. No relay may ask who is allowed.`
    );
    return null;
  }
  return value ?? null;
}

/** The settings of Backstage Together, or null when it is off. */
export function readTogetherConfig(
  settings: TogetherSettings
): TogetherConfig | null {
  const benefitIds = readList(settings.TOGETHER_BENEFIT_IDS);
  const { POLAR_ACCESS_TOKEN: polarToken, TOGETHER_SIGNING_KEY: seed } =
    settings;
  if (!(benefitIds.length > 0 && polarToken && seed)) {
    return null;
  }
  const signingKey = readSigningKey(seed);
  if (!signingKey) {
    console.error(
      "TOGETHER_SIGNING_KEY is not 32 bytes in base64url. Backstage Together is off."
    );
    return null;
  }
  return {
    benefitIds,
    polarToken,
    publicKey: createPublicKey(signingKey),
    relays: readRelays(settings.TOGETHER_RELAYS),
    relayToken: readRelayToken(settings.TOGETHER_RELAY_TOKEN),
    signingKey,
  };
}
