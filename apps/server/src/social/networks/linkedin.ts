import { NETWORK_LIMITS } from "@backstage/social/networks";
import { NetworkFailure } from "../problem.js";
import type { Social } from "../store.js";
import type { Adapter, Delivery, SignIn } from "./adapter.js";
import { callNetwork, formInit, jsonInit, pause, readJson } from "./http.js";
import { callbackUrl, readTokens } from "./oauth.js";

const SIGN_IN = "https://www.linkedin.com/oauth/v2";
const API = "https://api.linkedin.com";
/** LinkedIn keeps a version for about a year, then this has to move on. */
const LINKEDIN_VERSION = "202610";
const SCOPES = "openid profile w_member_social";
const UPLOAD_HOST = /(?:^|\.)linkedin\.com$/;
const RESERVED = /[\\()[\]{}<>@|~*_]/g;
const QUOTES = /^"|"$/g;
const VIDEO_LOOK = 5000;
const VIDEO_LOOKS = 60;

interface VideoUpload {
  uploadInstructions?: {
    firstByte: number;
    lastByte: number;
    uploadUrl: string;
  }[];
  uploadToken?: string;
  video?: string;
}

function apiInit(token: string, body?: unknown): RequestInit {
  const init = body === undefined ? {} : jsonInit(body);
  return {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${token}`,
      "LinkedIn-Version": LINKEDIN_VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
    },
  };
}

/** LinkedIn reads some characters as markup unless they are escaped. */
export function escapeCommentary(text: string): string {
  return text.replace(RESERVED, "\\$&");
}

export const linkedinSignIn: SignIn = {
  start: (social, { state }) => {
    const query = new URLSearchParams({
      client_id: social.config.linkedin?.id ?? "",
      redirect_uri: callbackUrl(social, "linkedin"),
      response_type: "code",
      scope: SCOPES,
      state,
    });
    return Promise.resolve(`${SIGN_IN}/authorization?${query}`);
  },
  finish: async (social, { code }) => {
    const login = await readTokens(
      social,
      await callNetwork(
        social,
        { network: "linkedin", url: `${SIGN_IN}/accessToken` },
        formInit({
          client_id: social.config.linkedin?.id ?? "",
          client_secret: social.config.linkedin?.secret ?? "",
          code,
          grant_type: "authorization_code",
          redirect_uri: callbackUrl(social, "linkedin"),
        })
      )
    );
    const me = await readJson<{ name: string; sub: string }>(
      await callNetwork(
        social,
        { network: "linkedin", url: `${API}/v2/userinfo` },
        { headers: { Authorization: `Bearer ${login.tokens.access}` } }
      )
    );
    if (!me.sub) {
      throw new NetworkFailure("later", "LinkedIn did not say who you are.");
    }
    return {
      ...login,
      externalId: me.sub,
      limits: NETWORK_LIMITS.linkedin,
      name: me.name ?? "Your profile",
      server: "https://www.linkedin.com",
    };
  },
};

async function putFile(
  social: Social,
  { signal, tokens }: Delivery,
  url: string | undefined,
  bytes: Uint8Array<ArrayBuffer>
): Promise<Response> {
  // The address comes from an answer, so it is checked before a login goes out.
  if (!(url && URL.canParse(url) && UPLOAD_HOST.test(new URL(url).hostname))) {
    throw new NetworkFailure("later", "LinkedIn did not take the file.");
  }
  return await callNetwork(
    social,
    { network: "linkedin", signal, uploads: true, url },
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${tokens.access}`,
        "Content-Type": "application/octet-stream",
      },
      body: bytes,
    }
  );
}

async function uploadImage(
  social: Social,
  delivery: Delivery,
  owner: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  const response = await callNetwork(
    social,
    {
      network: "linkedin",
      signal: delivery.signal,
      url: `${API}/rest/images?action=initializeUpload`,
    },
    apiInit(delivery.tokens.access, { initializeUploadRequest: { owner } })
  );
  const { value } = await readJson<{
    value: { image?: string; uploadUrl?: string };
  }>(response);
  await putFile(social, delivery, value?.uploadUrl, bytes);
  if (!value?.image) {
    throw new NetworkFailure("later", "LinkedIn did not take the file.");
  }
  return value.image;
}

/** Waits until LinkedIn can play the video, as far as it lets us look. */
async function waitForVideo(social: Social, delivery: Delivery, video: string) {
  for (let look = 0; look < VIDEO_LOOKS; look += 1) {
    await pause(VIDEO_LOOK, delivery.signal);
    const response = await callNetwork(
      social,
      {
        network: "linkedin",
        signal: delivery.signal,
        url: `${API}/rest/videos/${encodeURIComponent(video)}`,
      },
      apiInit(delivery.tokens.access)
    ).catch((error) => {
      if (error instanceof NetworkFailure && error.kind === "refused") {
        return null;
      }
      throw error;
    });
    // A login that may only write gets no answer here; LinkedIn then finishes
    // the video after the post is made.
    const status = response
      ? (await readJson<{ status: string }>(response)).status
      : "AVAILABLE";
    if (status === "AVAILABLE") {
      return;
    }
    if (status === "PROCESSING_FAILED") {
      throw new NetworkFailure(
        "refused",
        "LinkedIn could not read this video."
      );
    }
  }
  throw new NetworkFailure("later", "LinkedIn is still preparing the video.");
}

async function uploadVideo(
  social: Social,
  delivery: Delivery,
  owner: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  const { signal, tokens } = delivery;
  const response = await callNetwork(
    social,
    {
      network: "linkedin",
      signal,
      url: `${API}/rest/videos?action=initializeUpload`,
    },
    apiInit(tokens.access, {
      initializeUploadRequest: {
        fileSizeBytes: bytes.length,
        owner,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    })
  );
  const { value } = await readJson<{ value: VideoUpload }>(response);
  if (!(value?.video && value.uploadInstructions)) {
    throw new NetworkFailure("later", "LinkedIn did not take the file.");
  }
  const parts: string[] = [];
  for (const { firstByte, lastByte, uploadUrl } of value.uploadInstructions) {
    const part = await putFile(
      social,
      delivery,
      uploadUrl,
      bytes.subarray(firstByte, lastByte + 1)
    );
    parts.push((part.headers.get("etag") ?? "").replace(QUOTES, ""));
  }
  await callNetwork(
    social,
    {
      network: "linkedin",
      signal,
      url: `${API}/rest/videos?action=finalizeUpload`,
    },
    apiInit(tokens.access, {
      finalizeUploadRequest: {
        uploadToken: value.uploadToken ?? "",
        uploadedPartIds: parts,
        video: value.video,
      },
    })
  );
  await waitForVideo(social, delivery, value.video);
  return value.video;
}

export const linkedin: Adapter = {
  prepare: async (social, delivery) => {
    const { account, alt, media, signal, target, tokens } = delivery;
    const author = `urn:li:person:${account.externalId}`;
    let file: string | null = null;
    if (media) {
      const upload = media.doc.kind === "image" ? uploadImage : uploadVideo;
      file = await upload(social, delivery, author, media.bytes);
    }
    return async () => {
      const response = await callNetwork(
        social,
        {
          network: "linkedin",
          publishes: true,
          signal,
          url: `${API}/rest/posts`,
        },
        apiInit(tokens.access, {
          author,
          commentary: escapeCommentary(target.text),
          ...(file
            ? {
                content: {
                  media: {
                    id: file,
                    ...(alt && media?.doc.kind === "image"
                      ? { altText: alt }
                      : {}),
                  },
                },
              }
            : {}),
          distribution: {
            feedDistribution: "MAIN_FEED",
            targetEntities: [],
            thirdPartyDistributionChannels: [],
          },
          isReshareDisabledByAuthor: false,
          lifecycleState: "PUBLISHED",
          visibility: "PUBLIC",
        })
      );
      const id = response.headers.get("x-restli-id");
      return {
        link: id ? `https://www.linkedin.com/feed/update/${id}/` : null,
      };
    };
  },
};
