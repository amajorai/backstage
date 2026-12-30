import { renderResetPasswordEmail } from "@backstage/email";
import { requireMailService, sendMail } from "./mail-delivery";

/** How long a reset link works. better-auth uses it, the email says it. */
export const RESET_LINK_SECONDS = 1800;

/**
 * Makes better-auth's `sendResetPassword`. The link always lands on `landing`,
 * whatever page the request named.
 *
 * The mail goes out after the answer. Waiting for it would make the answer
 * slower for an address that has an account than for one that has none.
 */
export function mailResetLink(landing: string) {
  return ({
    url,
    user,
  }: {
    url: string;
    user: { email: string; name?: string | null };
  }): Promise<void> => {
    const link = new URL(url);
    link.searchParams.set("callbackURL", landing);
    renderResetPasswordEmail({
      expiresInSeconds: RESET_LINK_SECONDS,
      name: user.name,
      url: link.href,
    })
      .then((email) => sendMail(user.email, email))
      .catch((error: unknown) => {
        console.error("A password reset mail did not go out:", error);
      });
    return Promise.resolve();
  };
}

/** Routes that do nothing but mail a link. */
const LINK_ROUTES = ["/request-password-reset", "/send-verification-email"];

/**
 * Runs before every auth route. A request for a mail with a link is refused
 * while mail is down, because better-auth answers "sent" also when it was not.
 * It is refused before the account is looked up, so the refusal is the same
 * for every address.
 */
export async function requireMailForLinks({
  path,
}: {
  path?: string;
}): Promise<void> {
  if (path && LINK_ROUTES.includes(path)) {
    await requireMailService();
  }
}

/** The part of better-auth's database adapter that deletes rows. */
export interface LinkStore {
  deleteMany: (query: {
    model: string;
    where: { field: string; operator?: "starts_with"; value: string }[];
  }) => Promise<number>;
}

/**
 * Makes better-auth's `onPasswordReset`. The used link is gone by then; this
 * removes the account's other links, from mails asked for earlier.
 */
export function dropOtherResetLinks(getStore: () => Promise<LinkStore>) {
  return async ({ user }: { user: { id: string } }): Promise<void> => {
    try {
      const store = await getStore();
      await store.deleteMany({
        model: "verification",
        where: [
          { field: "value", value: user.id },
          {
            field: "identifier",
            operator: "starts_with",
            value: "reset-password:",
          },
        ],
      });
    } catch (error) {
      // better-auth ends the account's sessions after this, which must happen.
      console.error("Old password reset links were not removed:", error);
    }
  };
}
