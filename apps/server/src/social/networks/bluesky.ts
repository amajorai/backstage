import { countBytes, findLinks } from "@backstage/social/count";
import { NETWORK_LIMITS } from "@backstage/social/networks";
import { NetworkFailure, SocialProblem } from "../problem.js";
import type { AccountDoc, Social } from "../store.js";
import type {
  Adapter,
  Delivery,
  LinkedAccount,
  Login,
  Tokens,
} from "./adapter.js";
import { callNetwork, jsonInit, readJson } from "./http.js";

const APP_PASSWORD = /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/i;
const HANDLE = /^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i;
const TAG = /(^|\s)(#[^\s#.,;:!?'")\]]+)/g;
const ONLY_DIGITS = /^#\d+$/;
const MENTION = /(^|[\s(])(@(?:[a-z0-9-]+\.)+[a-z0-9-]*[a-z0-9])/gi;
const LEADING_AT = /^@/;
const TAG_LENGTH = 64;
const TID_LETTERS = "234567abcdefghijklmnopqrstuvwxyz";
/** 1000 microseconds, each with 1024 numbers: what a key can tell apart. */
const KEYS_PER_MS = 1_024_000;
const HALF_HOUR = 30 * 60_000;
const TWO_WEEKS = 14 * 24 * 3_600_000;

interface SessionBody {
  accessJwt: string;
  did: string;
  handle: string;
  refreshJwt: string;
}

interface Facet {
  features: Record<string, string>[];
  index: { byteEnd: number; byteStart: number };
}

/**
 * A record name in the form Bluesky uses (a timestamp in sortable base32).
 * A target keeps it over every try, so a repeat lands on the same post. Two
 * posts must not share one: the later would replace the first. So the clock's
 * missing microseconds are random too. `random` is from 0 up to 1.
 */
export function makeRecordKey(now: Date, random: number): string {
  let rest =
    BigInt(now.getTime()) * BigInt(KEYS_PER_MS) +
    BigInt(Math.floor(random * KEYS_PER_MS));
  let key = "";
  for (let index = 0; index < 13; index += 1) {
    key = TID_LETTERS[Number(rest % 32n)] + key;
    rest /= 32n;
  }
  return key;
}

function endpoint(social: Social, method: string): string {
  return `${social.config.blueskyService}/xrpc/${method}`;
}

/** The end of a login token, read from the token itself. */
function tokenEnd(token: string, now: Date): Date {
  try {
    const body = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")
    ) as { exp?: unknown };
    if (typeof body.exp === "number") {
      return new Date(body.exp * 1000);
    }
  } catch {
    // Not a token we can read; renew it soon instead.
  }
  return new Date(now.getTime() + HALF_HOUR);
}

function readSession(social: Social, body: Partial<SessionBody>): Login {
  if (!(body.accessJwt && body.refreshJwt)) {
    throw new NetworkFailure("later", "Bluesky sent an answer we cannot read.");
  }
  const now = social.now();
  return {
    expiresAt: tokenEnd(body.accessJwt, now),
    renewAt: new Date(now.getTime() + TWO_WEEKS),
    tokens: { access: body.accessJwt, refresh: body.refreshJwt },
  };
}

/** Signs in with a handle and an app password. The password is not kept. */
export async function linkBluesky(
  social: Social,
  input: { handle: string; password: string }
): Promise<LinkedAccount> {
  const handle = input.handle.trim().replace(LEADING_AT, "");
  if (!HANDLE.test(handle)) {
    throw new SocialProblem(
      400,
      "Enter your full Bluesky handle, such as name.bsky.social."
    );
  }
  const password = input.password.trim();
  if (!APP_PASSWORD.test(password)) {
    throw new SocialProblem(
      400,
      "That is not an app password. It looks like abcd-efgh-ijkl-mnop."
    );
  }
  const response = await callNetwork(
    social,
    {
      network: "bluesky",
      url: endpoint(social, "com.atproto.server.createSession"),
    },
    jsonInit({ identifier: handle, password })
  ).catch((error) => {
    if (error instanceof NetworkFailure && error.kind === "unlinked") {
      throw new SocialProblem(
        400,
        "Bluesky does not know this handle and app password."
      );
    }
    throw error;
  });
  const body = await readJson<SessionBody>(response);
  const login = readSession(social, body);
  if (!(body.did && body.handle)) {
    throw new NetworkFailure("later", "Bluesky sent an answer we cannot read.");
  }
  return {
    ...login,
    externalId: body.did,
    limits: NETWORK_LIMITS.bluesky,
    name: `@${body.handle}`,
    server: social.config.blueskyService ?? "",
  };
}

async function renew(
  social: Social,
  _account: AccountDoc,
  tokens: Tokens
): Promise<Login> {
  const response = await callNetwork(
    social,
    {
      network: "bluesky",
      url: endpoint(social, "com.atproto.server.refreshSession"),
    },
    {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.refresh}` },
    }
  );
  return readSession(social, await readJson<SessionBody>(response));
}

function facetAt(text: string, index: number, part: string): Facet["index"] {
  const byteStart = countBytes(text.slice(0, index));
  return { byteEnd: byteStart + countBytes(part), byteStart };
}

/** Bluesky makes nothing clickable by itself: links, tags and names are marked. */
export async function findFacets(
  text: string,
  resolve: (handle: string) => Promise<string | null>
): Promise<Facet[]> {
  const facets: Facet[] = findLinks(text).map(({ index, url }) => ({
    index: facetAt(text, index, url),
    features: [{ $type: "app.bsky.richtext.facet#link", uri: url }],
  }));
  for (const match of text.matchAll(TAG)) {
    const [, before = "", tag = ""] = match;
    if (tag.length <= TAG_LENGTH && !ONLY_DIGITS.test(tag)) {
      facets.push({
        index: facetAt(text, match.index + before.length, tag),
        features: [{ $type: "app.bsky.richtext.facet#tag", tag: tag.slice(1) }],
      });
    }
  }
  for (const match of text.matchAll(MENTION)) {
    const [, before = "", mention = ""] = match;
    const did = await resolve(mention.slice(1));
    if (did) {
      facets.push({
        index: facetAt(text, match.index + before.length, mention),
        features: [{ $type: "app.bsky.richtext.facet#mention", did }],
      });
    }
  }
  return facets.sort((a, b) => a.index.byteStart - b.index.byteStart);
}

async function upload(social: Social, delivery: Delivery) {
  const { alt, media, signal, tokens } = delivery;
  if (!media) {
    return;
  }
  const response = await callNetwork(
    social,
    {
      network: "bluesky",
      signal,
      uploads: true,
      url: endpoint(social, "com.atproto.repo.uploadBlob"),
    },
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens.access}`,
        "Content-Type": media.doc.type,
      },
      body: media.bytes,
    }
  );
  const { blob } = await readJson<{ blob: unknown }>(response);
  if (!blob) {
    throw new NetworkFailure("later", "Bluesky did not take the file.");
  }
  const { height, width } = media.doc;
  const shape = height && width ? { aspectRatio: { height, width } } : {};
  return media.doc.kind === "image"
    ? {
        $type: "app.bsky.embed.images",
        images: [{ alt, image: blob, ...shape }],
      }
    : {
        $type: "app.bsky.embed.video",
        video: blob,
        ...(alt ? { alt } : {}),
        ...shape,
      };
}

export const bluesky: Adapter = {
  renew,
  revoke: (social, _account, tokens) =>
    callNetwork(
      social,
      {
        network: "bluesky",
        url: endpoint(social, "com.atproto.server.deleteSession"),
      },
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokens.refresh}` },
      }
    ),
  prepare: async (social, delivery) => {
    const { account, signal, target, tokens } = delivery;
    const embed = await upload(social, delivery);
    const facets = await findFacets(target.text, async (handle) => {
      const query = new URLSearchParams({ handle });
      const found = await callNetwork(social, {
        network: "bluesky",
        signal,
        url: `${endpoint(social, "com.atproto.identity.resolveHandle")}?${query}`,
      }).catch(() => null);
      if (!found) {
        return null;
      }
      const { did } = await readJson<{ did: string }>(found);
      return did ?? null;
    });
    return async () => {
      await callNetwork(
        social,
        {
          network: "bluesky",
          publishes: true,
          signal,
          url: endpoint(social, "com.atproto.repo.putRecord"),
        },
        jsonInit(
          {
            repo: account.externalId,
            collection: "app.bsky.feed.post",
            rkey: target.key,
            record: {
              $type: "app.bsky.feed.post",
              text: target.text,
              createdAt: social.now().toISOString(),
              ...(facets.length > 0 ? { facets } : {}),
              ...(embed ? { embed } : {}),
            },
          },
          tokens.access
        )
      );
      return {
        link: `https://bsky.app/profile/${account.externalId}/post/${target.key}`,
      };
    };
  },
};
