import { client } from "@backstage/db";
import { env } from "@backstage/env/server";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { createAuthMiddleware } from "better-auth/api";
import { captcha } from "better-auth/plugins";
import {
  sendAccountVerification,
  VERIFICATION_LINK_SECONDS,
} from "./email-verification";
import {
  dropOtherResetLinks,
  mailResetLink,
  RESET_LINK_SECONDS,
  requireMailForReset,
} from "./password-reset";
import { requireOwnSession } from "./verification-session";

// Sign-up sends mail and sign-in checks passwords, so both need the human check.
// A production server refuses to start without it rather than run unprotected.
const turnstileSecret = env.TURNSTILE_SECRET_KEY;
if (env.NODE_ENV === "production" && !turnstileSecret) {
  throw new Error("TURNSTILE_SECRET_KEY is required in production");
}

// The link in the verification mail only counts in a browser that is signed in
// as that account. Anyone else is sent to the sign-in form (see
// verification-session.ts for why).
const verifiedBySameAccount = requireOwnSession(
  (headers) => auth.api.getSession({ headers }),
  new URL("/login?verify=sign-in", env.CORS_ORIGIN).href
);

const dropResetLinks: (data: { user: { id: string } }) => Promise<void> =
  dropOtherResetLinks(async () => (await auth.$context).adapter);

// Billing is not part of the auth server. Backstage shares its Polar
// organization with other products, and Polar allows one external ID per
// customer, so this account never writes its ID onto a Polar customer. The
// routes in apps/server/src/routes/polar.ts find the customer by the verified
// email instead.
export const auth = betterAuth({
  database: mongodbAdapter(client),
  // Only the website signs in here. There is no phone app, so no app schemes.
  trustedOrigins: [env.CORS_ORIGIN],
  emailAndPassword: {
    enabled: true,
    resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
    // Whoever knew the old password is signed out everywhere.
    revokeSessionsOnPasswordReset: true,
    // The site's page for the new password (apps/web, reset-password/open).
    sendResetPassword: mailResetLink(
      new URL("/reset-password/open", env.CORS_ORIGIN).href
    ),
    onPasswordReset: dropResetLinks,
  },
  hooks: { before: createAuthMiddleware(requireMailForReset) },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    expiresIn: VERIFICATION_LINK_SECONDS,
    sendVerificationEmail: ({ user, url }) =>
      sendAccountVerification(user, url),
    onEmailVerification: verifiedBySameAccount,
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: "none",
      secure: true,
      httpOnly: true,
    },
  },
  plugins: [
    ...(turnstileSecret
      ? [
          captcha({
            provider: "cloudflare-turnstile",
            secretKey: turnstileSecret,
            // Every route that sends mail or checks a password.
            endpoints: [
              "/sign-up/email",
              "/sign-in/email",
              "/request-password-reset",
              "/forget-password",
              "/send-verification-email",
            ],
          }),
        ]
      : []),
  ],
});
