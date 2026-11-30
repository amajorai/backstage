import { randomUUID } from "node:crypto";
import { env } from "@backstage/env/server";
import type { Context } from "hono";
import { verifyRenewalAuth } from "./renewal-auth";
import { POLAR_BASE } from "./shared";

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

  let body: unknown;
  try {
    body = JSON.parse(auth.bodyText);
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  if (!body || typeof body !== "object") {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const event = body as {
    type?: unknown;
    orderId?: unknown;
    data?: { id?: unknown };
  };
  const webhookRequest = c.req.header("webhook-signature") !== undefined;
  if (webhookRequest && event.type !== "order.paid") {
    return c.json({ ignored: true });
  }
  const orderId = webhookRequest ? event.data?.id : event.orderId;
  if (typeof orderId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(orderId)) {
    return c.json({ error: "Paid renewal order required" }, 400);
  }
  const renewalProduct = process.env.POLAR_RENEWAL_PRODUCT_ID;
  if (!renewalProduct) {
    return c.json({ error: "Renewal product unavailable" }, 503);
  }
  const orderResponse = await fetch(
    `${POLAR_BASE}/v1/orders/${encodeURIComponent(orderId)}`,
    {
      headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!orderResponse.ok) {
    return c.json({ error: "Order verification failed" }, 502);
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
    return c.json({ error: "Not a paid renewal order" }, 400);
  }
  const email = order.customer.email.trim().toLowerCase();
  const customersRes = await fetch(
    `${POLAR_BASE}/v1/customers/?email=${encodeURIComponent(email)}&limit=1`,
    { headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` } }
  );
  if (!customersRes.ok) {
    return c.json({ error: "Failed to reach Polar" }, 502);
  }

  const customers = (await customersRes.json()) as {
    items: Array<{ id: string }>;
  };
  const customer = customers.items?.[0];
  if (!customer || customer.id !== order.customer_id) {
    return c.json({ error: "Order customer mismatch" }, 400);
  }

  // Polar's /v1/license-keys/ list endpoint silently ignores customer_id as a
  // query parameter — it only honours organization_id/benefit_id/page/limit.
  // So we have to fetch org-wide and filter on `customer_id` client-side.
  // We paginate so an org with many license keys still finds the customer's.
  interface LicenseKey {
    id: string;
    customer_id: string;
    expires_at: string | null;
    status: string;
    created_at: string;
  }
  interface ListResponse {
    items: LicenseKey[];
    pagination?: { total_count?: number; max_page?: number };
  }

  const matchingKeys: LicenseKey[] = [];
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 50; // hard ceiling to avoid runaway loops
  let page = 1;
  let maxPage = 1;
  while (page <= Math.min(maxPage, MAX_PAGES)) {
    const keysRes = await fetch(
      `${POLAR_BASE}/v1/license-keys/?limit=${PAGE_LIMIT}&page=${page}`,
      { headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` } }
    );
    if (!keysRes.ok) {
      return c.json({ error: "Failed to fetch license keys" }, 502);
    }

    const keysData = (await keysRes.json()) as ListResponse;
    for (const k of keysData.items ?? []) {
      if (k.customer_id === customer.id && k.status === "granted") {
        matchingKeys.push(k);
      }
    }
    maxPage = keysData.pagination?.max_page ?? page;
    page += 1;
  }

  // Pick the most-recently-created granted key
  const activeKey = matchingKeys.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )[0];
  if (!activeKey) {
    return c.json(
      { error: "No active license key found for this customer" },
      404
    );
  }

  const { client } = await import("@backstage/db");
  const locks = client.collection<{ _id: string; until: Date; owner: string }>(
    "renewal_locks"
  );
  const receipts = client.collection<{
    _id: string;
    licenseKeyId: string;
    newExpiresAt: string;
    applied: boolean;
  }>("renewal_receipts");
  const now = new Date();
  const lockOwner = randomUUID();
  await locks.deleteOne({ _id: activeKey.id, until: { $lte: now } });
  try {
    await locks.insertOne({
      _id: activeKey.id,
      until: new Date(now.getTime() + 120_000),
      owner: lockOwner,
    });
  } catch {
    return c.json({ error: "Renewal in progress; retry later" }, 409);
  }
  try {
    let receipt = await receipts.findOne({ _id: orderId });
    if (receipt && receipt.licenseKeyId !== activeKey.id) {
      return c.json({ error: "Order already consumed" }, 409);
    }
    if (!receipt) {
      if (
        await receipts.findOne({ licenseKeyId: activeKey.id, applied: false })
      ) {
        return c.json({ error: "Previous renewal must complete first" }, 409);
      }
      const currentResponse = await fetch(
        `${POLAR_BASE}/v1/license-keys/${activeKey.id}`,
        {
          headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` },
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!currentResponse.ok) {
        return c.json({ error: "License lookup failed" }, 502);
      }
      const current = (await currentResponse.json()) as {
        expires_at?: string | null;
      };
      const base = current.expires_at
        ? new Date(Math.max(new Date(current.expires_at).getTime(), Date.now()))
        : new Date();
      if (!Number.isFinite(base.getTime())) {
        return c.json({ error: "Invalid license expiry" }, 502);
      }
      base.setFullYear(base.getFullYear() + 1);
      receipt = {
        _id: orderId,
        licenseKeyId: activeKey.id,
        newExpiresAt: base.toISOString(),
        applied: false,
      };
      await receipts.insertOne(receipt);
    }
    if (!receipt.applied) {
      const patchRes = await fetch(
        `${POLAR_BASE}/v1/license-keys/${activeKey.id}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ expires_at: receipt.newExpiresAt }),
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!patchRes.ok) {
        return c.json({ error: "Failed to extend license" }, 502);
      }
      await receipts.updateOne({ _id: orderId }, { $set: { applied: true } });
    }
    return c.json({
      success: true,
      licenseKeyId: activeKey.id,
      newExpiresAt: receipt.newExpiresAt,
    });
  } finally {
    await locks.deleteOne({ _id: activeKey.id, owner: lockOwner });
  }
}
