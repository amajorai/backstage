import { auth } from "@backstage/auth";
import { verifiedCustomerEmail } from "../routes/polar/shared.js";

/**
 * The email of the signed-in person behind a request, or null when it may not
 * act for them. Reading works without an Origin header: the site's own server
 * and a browser on the same address send none. A change needs one of ours.
 */
export async function ownerOf(request: Request): Promise<string | null> {
  if (request.method !== "GET") {
    return await verifiedCustomerEmail(request);
  }
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.emailVerified
    ? session.user.email.trim().toLowerCase()
    : null;
}
