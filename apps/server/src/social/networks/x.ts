import { NETWORK_LIMITS } from "@backstage/social/networks";
import { NetworkFailure } from "../problem.js";
import type { AccountDoc, Social } from "../store.js";
import type { Adapter, Delivery, Login, SignIn, Tokens } from "./adapter.js";
import { callNetwork, formInit, jsonInit, pause, readJson } from "./http.js";
import { callbackUrl, challengeOf, readTokens } from "./oauth.js";

const API = "https://api.x.com/2";
const SCOPES = "tweet.read tweet.write users.read media.write offline.access";
const PART_BYTES = 4 * 1024 * 1024;
const TWO_WEEKS = 14 * 24 * 3_600_000;

interface UploadBody {
  data: {
    id?: string;
    processing_info?: { check_after_secs?: number; state?: string };
  };
}

function appKeys(social: Social): { id: string; secret: string } {
  const app = social.config.x;
  if (!app) {
    throw new NetworkFailure("refused", "X is not available right now.");
  }
  return app;
}

function appHeader(social: Social): Record<string, string> {
  const { id, secret } = appKeys(social);
  const pair = `${encodeURIComponent(id)}:${encodeURIComponent(secret)}`;
  return { Authorization: `Basic ${Buffer.from(pair).toString("base64")}` };
}

async function trade(
  social: Social,
  fields: Record<string, string>
): Promise<Login> {
  const login = await readTokens(
    social,
    await callNetwork(
      social,
      { network: "x", url: `${API}/oauth2/token` },
      formInit(fields, appHeader(social))
    )
  );
  return {
    ...login,
    // X ends a login that nobody renewed for a long time.
    renewAt: new Date(social.now().getTime() + TWO_WEEKS),
  };
}

export const xSignIn: SignIn = {
  start: (social, { state, verifier }) => {
    const query = new URLSearchParams({
      client_id: appKeys(social).id,
      code_challenge: challengeOf(verifier),
      code_challenge_method: "S256",
      redirect_uri: callbackUrl(social, "x"),
      response_type: "code",
      scope: SCOPES,
      state,
    });
    return Promise.resolve(`https://x.com/i/oauth2/authorize?${query}`);
  },
  finish: async (social, { code, verifier }) => {
    const login = await trade(social, {
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl(social, "x"),
    });
    const { data } = await readJson<{
      data: { id?: string; username?: string };
    }>(
      await callNetwork(
        social,
        { network: "x", url: `${API}/users/me` },
        { headers: { Authorization: `Bearer ${login.tokens.access}` } }
      )
    );
    if (!(data?.id && data.username)) {
      throw new NetworkFailure("later", "X did not say who you are.");
    }
    return {
      ...login,
      externalId: data.id,
      limits: NETWORK_LIMITS.x,
      name: `@${data.username}`,
      server: "https://x.com",
    };
  },
};

/** X takes a file in parts, then may need a while to prepare a video. */
async function upload(
  social: Social,
  { alt, media, signal, tokens }: Delivery
): Promise<string | null> {
  if (!media) {
    return null;
  }
  const auth = { Authorization: `Bearer ${tokens.access}` };
  const send = async (path: string, init: RequestInit, uploads = false) => {
    const response = await callNetwork(
      social,
      { network: "x", signal, uploads, url: `${API}/media/${path}` },
      init
    );
    return (await readJson<UploadBody>(response)).data;
  };
  const started = await send(
    "upload/initialize",
    jsonInit(
      {
        media_category:
          media.doc.kind === "image" ? "tweet_image" : "tweet_video",
        media_type: media.doc.type,
        total_bytes: media.doc.bytes,
      },
      tokens.access
    )
  );
  const id = started?.id;
  if (!id) {
    throw new NetworkFailure("later", "X did not take the file.");
  }
  for (let start = 0, part = 0; start < media.bytes.length; part += 1) {
    const form = new FormData();
    form.set("segment_index", String(part));
    form.set(
      "media",
      new Blob([media.bytes.subarray(start, start + PART_BYTES)])
    );
    await send(
      `upload/${id}/append`,
      { method: "POST", headers: auth, body: form },
      true
    );
    start += PART_BYTES;
  }
  let progress = await send(`upload/${id}/finalize`, {
    method: "POST",
    headers: auth,
  });
  let info = progress?.processing_info;
  while (info?.state === "pending" || info?.state === "in_progress") {
    await pause((info.check_after_secs ?? 5) * 1000, signal);
    const query = new URLSearchParams({ command: "STATUS", media_id: id });
    progress = await send(`upload?${query}`, { headers: auth });
    info = progress?.processing_info;
  }
  if (info?.state === "failed") {
    throw new NetworkFailure("refused", "X could not read this file.");
  }
  if (alt) {
    await send(
      "metadata",
      jsonInit({ id, metadata: { alt_text: { text: alt } } }, tokens.access)
    );
  }
  return id;
}

export const x: Adapter = {
  renew: (social: Social, _account: AccountDoc, tokens: Tokens) =>
    trade(social, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh ?? "",
    }),
  revoke: (social, _account, tokens) =>
    callNetwork(
      social,
      { network: "x", url: `${API}/oauth2/revoke` },
      formInit({ token: tokens.refresh ?? tokens.access }, appHeader(social))
    ),
  prepare: async (social, delivery) => {
    const { account, signal, target, tokens } = delivery;
    const mediaId = await upload(social, delivery);
    return async () => {
      const response = await callNetwork(
        social,
        { network: "x", publishes: true, signal, url: `${API}/tweets` },
        jsonInit(
          {
            text: target.text,
            ...(mediaId ? { media: { media_ids: [mediaId] } } : {}),
          },
          tokens.access
        )
      );
      const { data } = await readJson<{ data: { id?: string } }>(response);
      return {
        link: data?.id
          ? `https://x.com/${account.name.slice(1)}/status/${data.id}`
          : null,
      };
    };
  },
};
