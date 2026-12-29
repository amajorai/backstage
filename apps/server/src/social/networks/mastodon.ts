import {
  MEDIA_MAX_BYTES,
  NETWORK_LIMITS,
  type NetworkLimits,
} from "@backstage/social/networks";
import { NetworkFailure } from "../problem.js";
import { seal, unseal } from "../seal.js";
import type { Social } from "../store.js";
import type { Adapter, Delivery, SignIn } from "./adapter.js";
import { callNetwork, formInit, jsonInit, pause, readJson } from "./http.js";
import { callbackUrl, readTokens } from "./oauth.js";

const SCOPES = "read:accounts write:media write:statuses";
const MEDIA_LOOK = 3000;

interface AppKeys {
  client_id: string;
  client_secret: string;
}

interface InstanceBody {
  configuration: {
    media_attachments?: {
      description_limit?: number;
      image_matrix_limit?: number;
      image_size_limit?: number;
      video_size_limit?: number;
    };
    statuses?: { max_characters?: number };
  };
}

function bearer(token: string): RequestInit {
  return { headers: { Authorization: `Bearer ${token}` } };
}

/** Backstage's registration at a server; the first link there makes it. */
async function appAt(social: Social, server: string): Promise<AppKeys> {
  const id = `${server} ${callbackUrl(social, "mastodon")}`;
  const known = await social.apps.findOne({ _id: id });
  const keys =
    known && unseal<AppKeys>(social.config.key, `app:${id}`, known.secret);
  if (keys) {
    return keys;
  }
  const response = await callNetwork(
    social,
    { network: "mastodon", url: `${server}/api/v1/apps` },
    jsonInit({
      client_name: "Backstage",
      redirect_uris: callbackUrl(social, "mastodon"),
      scopes: SCOPES,
      website: social.config.siteOrigin,
    })
  );
  const made = await readJson<AppKeys>(response);
  if (!(made.client_id && made.client_secret)) {
    throw new NetworkFailure("later", "This Mastodon server took no sign-in.");
  }
  const fresh = {
    client_id: made.client_id,
    client_secret: made.client_secret,
  };
  await social.apps.updateOne(
    { _id: id },
    { $set: { secret: seal(social.config.key, `app:${id}`, fresh) } },
    { upsert: true }
  );
  return fresh;
}

/** Every server sets its own limits. The usual ones fill what it leaves out. */
async function limitsAt(
  social: Social,
  server: string
): Promise<NetworkLimits> {
  const usual = NETWORK_LIMITS.mastodon;
  const response = await callNetwork(social, {
    network: "mastodon",
    url: `${server}/api/v2/instance`,
  }).catch(() => null);
  if (!response) {
    return { ...usual, videoBytes: MEDIA_MAX_BYTES };
  }
  const { configuration } = await readJson<InstanceBody>(response);
  const files = configuration?.media_attachments;
  return {
    altCharacters: files?.description_limit ?? usual.altCharacters,
    characters: configuration?.statuses?.max_characters ?? usual.characters,
    imageBytes: files?.image_size_limit ?? usual.imageBytes,
    ...(files?.image_matrix_limit
      ? { imagePixels: files.image_matrix_limit }
      : {}),
    videoBytes: Math.min(
      files?.video_size_limit ?? usual.videoBytes,
      MEDIA_MAX_BYTES
    ),
  };
}

export const mastodonSignIn: SignIn = {
  start: async (social, { server, state }) => {
    const { client_id } = await appAt(social, server);
    const query = new URLSearchParams({
      client_id,
      redirect_uri: callbackUrl(social, "mastodon"),
      response_type: "code",
      scope: SCOPES,
      state,
    });
    return `${server}/oauth/authorize?${query}`;
  },
  finish: async (social, { code, server }) => {
    const keys = await appAt(social, server);
    const login = await readTokens(
      social,
      await callNetwork(
        social,
        { network: "mastodon", url: `${server}/oauth/token` },
        formInit({
          ...keys,
          code,
          grant_type: "authorization_code",
          redirect_uri: callbackUrl(social, "mastodon"),
          scope: SCOPES,
        })
      )
    );
    const me = await readJson<{ id: string; username: string }>(
      await callNetwork(
        social,
        {
          network: "mastodon",
          url: `${server}/api/v1/accounts/verify_credentials`,
        },
        bearer(login.tokens.access)
      )
    );
    if (!(me.id && me.username)) {
      throw new NetworkFailure("later", "Mastodon did not say who you are.");
    }
    const { host } = new URL(server);
    return {
      ...login,
      externalId: `${me.id}@${host}`,
      limits: await limitsAt(social, server),
      name: `@${me.username}@${host}`,
      server,
    };
  },
};

async function upload(
  social: Social,
  { account, alt, media, signal, tokens }: Delivery
): Promise<string | null> {
  if (!media) {
    return null;
  }
  const form = new FormData();
  form.set(
    "file",
    new Blob([media.bytes], { type: media.doc.type }),
    media.doc.name
  );
  if (alt) {
    form.set("description", alt);
  }
  const response = await callNetwork(
    social,
    {
      network: "mastodon",
      signal,
      uploads: true,
      url: `${account.server}/api/v2/media`,
    },
    { ...bearer(tokens.access), method: "POST", body: form }
  );
  const { id } = await readJson<{ id: string }>(response);
  if (!id) {
    throw new NetworkFailure("later", "Mastodon did not take the file.");
  }
  // 202, and 206 on each look, mean the server is still preparing the file.
  let { status } = response;
  while (status === 202 || status === 206) {
    await pause(MEDIA_LOOK, signal);
    const look = await callNetwork(
      social,
      {
        network: "mastodon",
        signal,
        url: `${account.server}/api/v1/media/${encodeURIComponent(id)}`,
      },
      bearer(tokens.access)
    );
    status = look.status;
  }
  return id;
}

export const mastodon: Adapter = {
  revoke: async (social, account, tokens) => {
    const keys = await appAt(social, account.server);
    return callNetwork(
      social,
      { network: "mastodon", url: `${account.server}/oauth/revoke` },
      formInit({ ...keys, token: tokens.access })
    );
  },
  prepare: async (social, delivery) => {
    const { account, signal, target, tokens } = delivery;
    const mediaId = await upload(social, delivery);
    return async () => {
      const init = jsonInit(
        {
          status: target.text,
          visibility: "public",
          ...(mediaId ? { media_ids: [mediaId] } : {}),
        },
        tokens.access
      );
      const response = await callNetwork(
        social,
        {
          network: "mastodon",
          publishes: true,
          signal,
          url: `${account.server}/api/v1/statuses`,
        },
        {
          ...init,
          // The server answers a repeat with the post it already made.
          headers: {
            ...(init.headers as Record<string, string>),
            "Idempotency-Key": target.key,
          },
        }
      );
      const { url } = await readJson<{ url: string }>(response);
      return { link: url ?? null };
    };
  },
};
