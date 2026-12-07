import { auth } from "@backstage/auth";
import { env } from "@backstage/env/server";
import { Hono } from "hono";
import { renewUpdates } from "./polar/renew-updates";
import {
  backstageBenefitIds,
  POLAR_BASE,
  verifiedCustomerEmail,
} from "./polar/shared";

export const polarRouter = new Hono();

// Every route here calls Polar with the server's token.
polarRouter.use("*", async (c, next) => {
  if (!env.POLAR_ACCESS_TOKEN) {
    return c.json({ error: "Billing is unavailable" }, 503);
  }
  await next();
});

/**
 * GET /api/polar/ownership
 * Whether the signed-in, email-verified account owns Backstage. The Polar
 * organization also sells other products, so only a grant of one of
 * Backstage's own license benefits (POLAR_LICENSE_BENEFIT_IDS) counts. The
 * customer is found by the verified email, and nothing is written to Polar.
 */
polarRouter.get("/ownership", async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    return c.json({ error: "Sign in required" }, 401);
  }
  if (!session.user.emailVerified) {
    return c.json({ error: "Verify your email first" }, 403);
  }
  const benefitIds = backstageBenefitIds();
  if (benefitIds.length === 0) {
    return c.json({ error: "Billing is unavailable" }, 503);
  }
  const email = session.user.email.trim().toLowerCase();
  const headers = { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` };

  const customersRes = await fetch(
    `${POLAR_BASE}/v1/customers/?email=${encodeURIComponent(email)}&limit=2`,
    { headers, signal: AbortSignal.timeout(15_000) }
  );
  if (!customersRes.ok) {
    return c.json({ error: "Failed to reach Polar" }, 502);
  }
  const customers = (await customersRes.json()) as {
    items?: Array<{ id: string; email?: string | null }>;
  };
  const customer = (customers.items ?? []).find(
    (item) => item.email?.trim().toLowerCase() === email
  );
  if (!customer) {
    return c.json({ owns: false });
  }

  const stateRes = await fetch(
    `${POLAR_BASE}/v1/customers/${encodeURIComponent(customer.id)}/state`,
    { headers, signal: AbortSignal.timeout(15_000) }
  );
  if (!stateRes.ok) {
    return c.json({ error: "Failed to reach Polar" }, 502);
  }
  const state = (await stateRes.json()) as {
    granted_benefits?: Array<{ benefit_id?: string }>;
  };
  const owns = (state.granted_benefits ?? []).some(
    (grant) => grant.benefit_id && benefitIds.includes(grant.benefit_id)
  );
  return c.json({ owns });
});

/**
 * A Polar customer portal session for the customer with this verified email,
 * or the status and message to answer with when there is none.
 */
async function portalSession(
  email: string
): Promise<
  | { ok: true; token: string; customerPortalUrl: string }
  | { ok: false; status: 404 | 502; error: string }
> {
  const customersRes = await fetch(
    `${POLAR_BASE}/v1/customers/?email=${encodeURIComponent(email)}&limit=2`,
    { headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` } }
  );
  if (!customersRes.ok) {
    return { ok: false, status: 502, error: "Failed to reach Polar" };
  }
  const customers = (await customersRes.json()) as {
    items?: Array<{ id: string; email?: string | null }>;
  };
  // The portal shows every purchase in the organization, so the customer
  // Polar returns must carry exactly this email, as /ownership also checks.
  const customer = (customers.items ?? []).find(
    (item) => item.email?.trim().toLowerCase() === email
  );
  if (!customer) {
    return {
      ok: false,
      status: 404,
      error: "No account found for this email address",
    };
  }
  const sessionRes = await fetch(`${POLAR_BASE}/v1/customer-sessions/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ customer_id: customer.id }),
  });
  if (!sessionRes.ok) {
    return { ok: false, status: 502, error: "Failed to create session" };
  }
  const session = (await sessionRes.json()) as {
    token: string;
    customer_portal_url: string;
  };
  return {
    ok: true,
    token: session.token,
    customerPortalUrl: session.customer_portal_url,
  };
}

/**
 * POST /api/polar/customer-session
 * Creates a portal session for the authenticated, email-verified account.
 * Returns the session token the client can use to call Polar portal endpoints directly.
 */
polarRouter.post("/customer-session", async (c) => {
  const email = await verifiedCustomerEmail(c.req.raw);
  if (!email) {
    return c.json({ error: "Verified account required" }, 401);
  }
  try {
    await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const session = await portalSession(email);
  if (!session.ok) {
    return c.json({ error: session.error }, session.status);
  }
  return c.json({
    token: session.token,
    customerPortalUrl: session.customerPortalUrl,
  });
});

/**
 * POST /api/polar/transfer
 * Finds a license key under a customer account and deactivates all existing activations
 * so the client can re-activate on the current device.
 *
 * Uses the authenticated, email-verified account to establish key ownership.
 */
polarRouter.post("/transfer", async (c) => {
  const email = await verifiedCustomerEmail(c.req.raw);
  if (!email) {
    return c.json({ error: "Verified account required" }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  if (!body || typeof body !== "object") {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const b = body as Record<string, unknown>;
  const licenseKey =
    typeof b.licenseKey === "string" ? b.licenseKey.trim() : "";
  const organizationId =
    typeof b.organizationId === "string" ? b.organizationId.trim() : "";

  if (!(licenseKey && organizationId)) {
    return c.json({ error: "licenseKey and organizationId are required" }, 400);
  }
  const benefitIds = backstageBenefitIds();
  if (benefitIds.length === 0) {
    return c.json({ error: "Billing is unavailable" }, 503);
  }
  // The authenticated verified email is the only customer lookup identity.
  const session = await portalSession(email);
  if (!session.ok) {
    return c.json({ error: session.error }, session.status);
  }

  // List all customer portal license keys to find the matching one
  const keysRes = await fetch(
    `${POLAR_BASE}/v1/customer-portal/license-keys/?limit=100`,
    {
      headers: { Authorization: `Bearer ${session.token}` },
    }
  );
  if (!keysRes.ok) {
    return c.json({ error: "Failed to fetch license keys" }, 502);
  }

  const keysData = (await keysRes.json()) as {
    items: Array<{
      id: string;
      key: string;
      organization_id?: string;
      benefit_id?: string;
    }>;
  };
  // The same customer can hold keys of the organization's other products.
  const matchedKey = keysData.items?.find(
    (k) =>
      k.key === licenseKey &&
      k.organization_id === organizationId &&
      benefitIds.includes(k.benefit_id ?? "")
  );

  if (!matchedKey) {
    return c.json(
      { error: "This license key is not associated with that account" },
      404
    );
  }

  // Fetch the license key with its activations (admin API)
  const keyDetailRes = await fetch(
    `${POLAR_BASE}/v1/license-keys/${matchedKey.id}`,
    {
      headers: { Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}` },
    }
  );
  if (!keyDetailRes.ok) {
    return c.json({ error: "Failed to fetch activation details" }, 502);
  }

  const keyDetail = (await keyDetailRes.json()) as {
    activations?: Array<{ id: string; label?: string }>;
  };

  const activations = keyDetail.activations ?? [];

  // Deactivate all existing activations in parallel
  const outcomes = await Promise.allSettled(
    activations.map((activation) =>
      fetch(`${POLAR_BASE}/v1/customer-portal/license-keys/deactivate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: licenseKey,
          organization_id: organizationId,
          activation_id: activation.id,
        }),
      })
    )
  );

  if (
    outcomes.some((result) => result.status === "rejected" || !result.value.ok)
  ) {
    return c.json(
      { error: "Some license activations could not be deactivated" },
      502
    );
  }
  return c.json({ success: true, deactivated: activations.length });
});

/**
 * POST /api/polar/renew-updates
 * Extends the update window on a customer's license key by 1 year.
 * The handler and its auth live in `polar/renew-updates.ts` and
 * `polar/renewal-auth.ts`.
 */
polarRouter.post("/renew-updates", renewUpdates);
