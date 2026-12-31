import { randomUUID } from "node:crypto";
import { env } from "@backstage/env/server";
import type { Context } from "hono";
import { POLAR_BASE, polarHeaders } from "./api";
import { verifyRenewalAuth } from "./renewal-auth";
import { backstageBenefitIds } from "./shared";

const ORDER_ID = /^[a-zA-Z0-9_-]{1,200}$/;
const PAGE_LIMIT = 100;
const MAX_PAGES = 50; // hard ceiling to avoid runaway loops

interface Failure {
  ok: false;
  status: 400 | 404 | 409 | 502;
  error: string;
}
type Step<T> = { ok: true; value: T } | Failure;
const fail = (status: Failure["status"], error: string): Failure => ({
  ok: false,
  status,
  error,
});

interface LicenseKey {
  id: string;
  customer_id: string;
  benefit_id?: string;
  expires_at: string | null;
  status: string;
  created_at: string;
}

const adminHeaders = () => polarHeaders(env.POLAR_ACCESS_TOKEN);

/** The order ID a request names: the webhook's order, or the manual one. */
function requestedOrderId(c: Context, bodyText: string): Step<string | null> {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return fail(400, "Invalid JSON");
  }
  if (!body || typeof body !== "object") {
    return fail(400, "Invalid JSON");
  }
  const event = body as {
    type?: unknown;
    orderId?: unknown;
    data?: { id?: unknown };
  };
  const webhookRequest = c.req.header("webhook-signature") !== undefined;
  if (webhookRequest && event.type !== "order.paid") {
    return { ok: true, value: null };
  }
  const orderId = webhookRequest ? event.data?.id : event.orderId;
  if (typeof orderId !== "string" || !ORDER_ID.test(orderId)) {
    return fail(400, "Paid renewal order required");
  }
  return { ok: true, value: orderId };
}

/** The customer of a paid order for the renewal product, checked with Polar. */
async function renewalCustomer(
  orderId: string,
  renewalProduct: string
): Promise<Step<string>> {
  const orderResponse = await fetch(
    `${POLAR_BASE}/v1/orders/${encodeURIComponent(orderId)}`,
    { headers: adminHeaders(), signal: AbortSignal.timeout(15_000) }
  );
  if (!orderResponse.ok) {
    return fail(502, "Order verification failed");
  }
  const order = (await orderResponse.json()) as {
    id?: string;
    paid?: boolean;
    product_id?: string;
    customer_id?: string;
    customer?: { email?: string };
  };
  if (
    order.id !== orderId ||
    order.paid !== true ||
    order.product_id !== renewalProduct ||
    typeof order.customer_id !== "string" ||
    typeof order.customer?.email !== "string"
  ) {
    return fail(400, "Not a paid renewal order");
  }
  const email = order.customer.email.trim().toLowerCase();
  const customersRes = await fetch(
    `${POLAR_BASE}/v1/customers/?email=${encodeURIComponent(email)}&limit=1`,
    { headers: adminHeaders() }
  );
  if (!customersRes.ok) {
    return fail(502, "Failed to reach Polar");
  }
  const customers = (await customersRes.json()) as {
    items: Array<{ id: string }>;
  };
  const customer = customers.items?.[0];
  if (!customer || customer.id !== order.customer_id) {
    return fail(400, "Order customer mismatch");
  }
  return { ok: true, value: customer.id };
}

/**
 * The customer's most recently created granted Backstage license key.
 *
 * Polar's /v1/license-keys/ list endpoint silently ignores customer_id as a
 * query parameter: it only honours organization_id/benefit_id/page/limit. So
 * we fetch the keys of Backstage's benefits and filter on `customer_id`
 * client-side, paginating so many license keys still find the customer's.
 * The organization sells other products with license keys of their own, and a
 * renewal may only ever extend a Backstage key.
 */
async function newestBackstageKey(
  customerId: string,
  benefitIds: string[]
): Promise<Step<LicenseKey>> {
  const benefitFilter = benefitIds
    .map((id) => `benefit_id=${encodeURIComponent(id)}`)
    .join("&");
  const matchingKeys: LicenseKey[] = [];
  let page = 1;
  let maxPage = 1;
  while (page <= Math.min(maxPage, MAX_PAGES)) {
    const keysRes = await fetch(
      `${POLAR_BASE}/v1/license-keys/?${benefitFilter}&limit=${PAGE_LIMIT}&page=${page}`,
      { headers: adminHeaders() }
    );
    if (!keysRes.ok) {
      return fail(502, "Failed to fetch license keys");
    }
    const keysData = (await keysRes.json()) as {
      items: LicenseKey[];
      pagination?: { total_count?: number; max_page?: number };
    };
    for (const key of keysData.items ?? []) {
      if (
        key.customer_id === customerId &&
        key.status === "granted" &&
        typeof key.benefit_id === "string" &&
        benefitIds.includes(key.benefit_id)
      ) {
        matchingKeys.push(key);
      }
    }
    maxPage = keysData.pagination?.max_page ?? page;
    page += 1;
  }
  const activeKey = matchingKeys.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )[0];
  if (!activeKey) {
    return fail(404, "No active license key found for this customer");
  }
  return { ok: true, value: activeKey };
}

interface Receipt {
  _id: string;
  licenseKeyId: string;
  newExpiresAt: string;
  applied: boolean;
}

/** One year past the key's current expiry, or past now when that is earlier. */
async function nextExpiry(keyId: string): Promise<Step<string>> {
  const currentResponse = await fetch(
    `${POLAR_BASE}/v1/license-keys/${keyId}`,
    { headers: adminHeaders(), signal: AbortSignal.timeout(15_000) }
  );
  if (!currentResponse.ok) {
    return fail(502, "License lookup failed");
  }
  const current = (await currentResponse.json()) as {
    expires_at?: string | null;
  };
  const base = current.expires_at
    ? new Date(Math.max(new Date(current.expires_at).getTime(), Date.now()))
    : new Date();
  if (!Number.isFinite(base.getTime())) {
    return fail(502, "Invalid license expiry");
  }
  base.setFullYear(base.getFullYear() + 1);
  return { ok: true, value: base.toISOString() };
}

/**
 * Extends the key once per order. The receipt is written before Polar is
 * changed, so a retry of the same order applies the same date and no more.
 */
async function extendOnce(
  orderId: string,
  keyId: string
): Promise<Step<string>> {
  const { client } = await import("@backstage/db");
  const locks = client.collection<{ _id: string; until: Date; owner: string }>(
    "renewal_locks"
  );
  const receipts = client.collection<Receipt>("renewal_receipts");
  const now = new Date();
  const lockOwner = randomUUID();
  await locks.deleteOne({ _id: keyId, until: { $lte: now } });
  try {
    await locks.insertOne({
      _id: keyId,
      until: new Date(now.getTime() + 120_000),
      owner: lockOwner,
    });
  } catch {
    return fail(409, "Renewal in progress; retry later");
  }
  try {
    let receipt = await receipts.findOne({ _id: orderId });
    if (receipt && receipt.licenseKeyId !== keyId) {
      return fail(409, "Order already consumed");
    }
    if (!receipt) {
      if (await receipts.findOne({ licenseKeyId: keyId, applied: false })) {
        return fail(409, "Previous renewal must complete first");
      }
      const expiry = await nextExpiry(keyId);
      if (!expiry.ok) {
        return expiry;
      }
      receipt = {
        _id: orderId,
        licenseKeyId: keyId,
        newExpiresAt: expiry.value,
        applied: false,
      };
      await receipts.insertOne(receipt);
    }
    if (!receipt.applied) {
      const patchRes = await fetch(`${POLAR_BASE}/v1/license-keys/${keyId}`, {
        method: "PATCH",
        headers: { ...adminHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ expires_at: receipt.newExpiresAt }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!patchRes.ok) {
        return fail(502, "Failed to extend license");
      }
      await receipts.updateOne({ _id: orderId }, { $set: { applied: true } });
    }
    return { ok: true, value: receipt.newExpiresAt };
  } finally {
    await locks.deleteOne({ _id: keyId, owner: lockOwner });
  }
}

/**
 * POST /api/polar/renew-updates
 * Extends the update window on a customer's license key by 1 year.
 * A verified paid renewal order identifies the customer and product.
 *
 * Auth is required, enforced two ways:
 *   1. Polar webhook signature (Standard Webhooks format) — three headers
 *      `webhook-id`, `webhook-timestamp`, `webhook-signature`. Verified as
 *      HMAC-SHA256 over `{id}.{timestamp}.{body}` using POLAR_WEBHOOK_SECRET,
 *      base64-encoded, in `v1,<sig>` format. Timestamp must be within ±5 min
 *      to prevent replay.
 *   2. Shared bearer secret (fallback for ops/manual extension) —
 *      `Authorization: Bearer <RENEWAL_BEARER_SECRET>`.
 * Without one of these, the request is rejected.
 */
export async function renewUpdates(c: Context) {
  const auth = await verifyRenewalAuth(c);
  if (!auth.ok) {
    return c.json({ error: auth.reason }, 401);
  }
  const requested = requestedOrderId(c, auth.bodyText);
  if (!requested.ok) {
    return c.json({ error: requested.error }, requested.status);
  }
  const orderId = requested.value;
  if (orderId === null) {
    return c.json({ ignored: true });
  }
  const renewalProduct = process.env.POLAR_RENEWAL_PRODUCT_ID;
  const benefitIds = backstageBenefitIds();
  if (!renewalProduct || benefitIds.length === 0) {
    return c.json({ error: "Renewal product unavailable" }, 503);
  }
  const customer = await renewalCustomer(orderId, renewalProduct);
  if (!customer.ok) {
    return c.json({ error: customer.error }, customer.status);
  }
  const activeKey = await newestBackstageKey(customer.value, benefitIds);
  if (!activeKey.ok) {
    return c.json({ error: activeKey.error }, activeKey.status);
  }
  const extended = await extendOnce(orderId, activeKey.value.id);
  if (!extended.ok) {
    return c.json({ error: extended.error }, extended.status);
  }
  return c.json({
    success: true,
    licenseKeyId: activeKey.value.id,
    newExpiresAt: extended.value,
  });
}
