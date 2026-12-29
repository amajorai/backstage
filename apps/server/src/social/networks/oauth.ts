import { createHash } from "node:crypto";
import type { Network } from "@backstage/social/networks";
import { NetworkFailure } from "../problem.js";
import type { Social } from "../store.js";
import type { Login } from "./adapter.js";
import { readJson } from "./http.js";

interface TokenBody {
  access_token: string;
  expires_in: number;
  refresh_token: string;
}

/** Where a network sends people back to. Registered at the network as is. */
export function callbackUrl(social: Social, network: Network): string {
  return `${social.config.siteOrigin}/api/social/callback/${network}`;
}

/** The public half of the proof that the same server started the sign-in. */
export function challengeOf(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Reads the tokens a network hands out, and how long they last. */
export async function readTokens(
  social: Social,
  response: Response
): Promise<Login> {
  const body = await readJson<TokenBody>(response);
  if (typeof body.access_token !== "string") {
    throw new NetworkFailure("later", "The network sent no login.");
  }
  const lasts = Number(body.expires_in);
  return {
    expiresAt:
      Number.isFinite(lasts) && lasts > 0
        ? new Date(social.now().getTime() + lasts * 1000)
        : null,
    renewAt: null,
    tokens: {
      access: body.access_token,
      ...(body.refresh_token ? { refresh: body.refresh_token } : {}),
    },
  };
}
