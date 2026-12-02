import { timingSafeEqual } from "node:crypto";

/**
 * Auth for POST /api/polar/renew-updates: a Polar webhook signature or the
 * shared bearer secret. The rules are described on `renewUpdates` in
 * `renew-updates.ts`.
 */
export interface AuthCtx {
  req: { header: (name: string) => string | undefined; raw: Request };
}

const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

/** Constant-time string equality. Length mismatch leaks length, acceptable for fixed-format secrets. */
function safeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return timingSafeEqual(aBuf, bBuf);
}

async function computeWebhookSignature(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  body: string
): Promise<string> {
  const enc = new TextEncoder();
  const signedPayload = `${webhookId}.${webhookTimestamp}.${body}`;
  // Polar uses the secret as raw bytes (including any `whsec_` prefix); it
  // does NOT base64-decode it per the strict Standard Webhooks spec.
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBytes = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(signedPayload)
  );
  return Buffer.from(sigBytes).toString("base64");
}

export async function verifyRenewalAuth(
  c: AuthCtx
): Promise<{ ok: true; bodyText: string } | { ok: false; reason: string }> {
  const bodyText = await c.req.raw.clone().text();

  const webhookId = c.req.header("webhook-id");
  const webhookTimestamp = c.req.header("webhook-timestamp");
  const webhookSigHeader = c.req.header("webhook-signature");
  const webhookSecret = process.env.POLAR_WEBHOOK_SECRET;
  const sharedSecret = process.env.RENEWAL_BEARER_SECRET;

  // Fail loud on misconfigured deploy rather than silently rejecting everything
  if (!(webhookSecret || sharedSecret)) {
    return {
      ok: false,
      reason:
        "Server misconfigured: POLAR_WEBHOOK_SECRET or RENEWAL_BEARER_SECRET must be set",
    };
  }

  if (webhookId && webhookTimestamp && webhookSigHeader) {
    if (!webhookSecret) {
      return { ok: false, reason: "Unauthorized" };
    }

    const ts = Number.parseInt(webhookTimestamp, 10);
    if (!Number.isFinite(ts)) {
      return { ok: false, reason: "Invalid webhook timestamp" };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > WEBHOOK_TOLERANCE_SECONDS) {
      return { ok: false, reason: "Webhook timestamp outside tolerance" };
    }

    const expected = await computeWebhookSignature(
      webhookSecret,
      webhookId,
      webhookTimestamp,
      bodyText
    );

    // The header is space-separated `v1,<sig> v1,<sig2> ...` to support key rotation
    for (const versioned of webhookSigHeader.split(" ").filter(Boolean)) {
      const [version, sig] = versioned.split(",", 2);
      if (version !== "v1" || !sig) {
        continue;
      }
      if (safeEqual(expected, sig)) {
        return { ok: true, bodyText };
      }
    }
    return { ok: false, reason: "Invalid webhook signature" };
  }

  const bearer = c.req.header("authorization");
  if (bearer && sharedSecret && safeEqual(bearer, `Bearer ${sharedSecret}`)) {
    return { ok: true, bodyText };
  }

  return { ok: false, reason: "Unauthorized" };
}
