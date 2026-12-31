import { POLAR_BASE, polarHeaders } from "./api";

/**
 * A Polar customer portal session for the customer with this verified email,
 * or the status and message to answer with when there is none. `accessToken`
 * is the server's own.
 */
export async function portalSession(
  email: string,
  accessToken: string | undefined,
  ask: typeof fetch = fetch
): Promise<
  | { ok: true; token: string; customerPortalUrl: string }
  | { ok: false; status: 404 | 502; error: string }
> {
  const customersRes = await ask(
    `${POLAR_BASE}/v1/customers/?email=${encodeURIComponent(email)}&limit=2`,
    { headers: polarHeaders(accessToken) }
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
  const sessionRes = await ask(`${POLAR_BASE}/v1/customer-sessions/`, {
    method: "POST",
    headers: {
      ...polarHeaders(accessToken),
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
