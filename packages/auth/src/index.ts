import { client } from "@backstage/db";
import { env } from "@backstage/env/server";
import { expo } from "@better-auth/expo";
import { checkout, polar, portal } from "@polar-sh/better-auth";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { captcha } from "better-auth/plugins";
import { sendAccountVerification } from "./email-verification";
import { polarClient } from "./lib/payments";
import { ensureVerifiedPolarCustomer } from "./polar-customer";

// Sign-up sends mail and sign-in checks passwords, so both need the human check.
// A production server refuses to start without it rather than run unprotected.
const turnstileSecret = env.TURNSTILE_SECRET_KEY;
if (env.NODE_ENV === "production" && !turnstileSecret) {
  throw new Error("TURNSTILE_SECRET_KEY is required in production");
}

export const auth = betterAuth({
  database: mongodbAdapter(client),
  trustedOrigins: [env.CORS_ORIGIN, "mybettertapp://", "exp://"],
  emailAndPassword: {
    enabled: true,
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    sendVerificationEmail: ({ user, url }) =>
      sendAccountVerification(user, url),
  },
  hooks: {
    before: createAuthMiddleware(async (context) => {
      if (
        !(context.path.startsWith("/customer/") || context.path === "/checkout")
      ) {
        return;
      }
      if (!env.POLAR_ACCESS_TOKEN) {
        throw new APIError("SERVICE_UNAVAILABLE", {
          message: "Billing is unavailable",
        });
      }
      const session = await getSessionFromCtx(context);
      if (context.query?.referenceId) {
        throw new APIError("FORBIDDEN", {
          message: "Customer references are not supported",
        });
      }
      await ensureVerifiedPolarCustomer(session?.user, polarClient);
    }),
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: "none",
      secure: true,
      httpOnly: true,
    },
  },
  plugins: [
    polar({
      client: polarClient,
      createCustomerOnSignUp: false,
      enableCustomerPortal: true,
      // The /checkout/pro link exists only when its product is configured.
      use: env.POLAR_PRODUCT_ID
        ? [
            checkout({
              products: [{ productId: env.POLAR_PRODUCT_ID, slug: "pro" }],
              successUrl: env.POLAR_SUCCESS_URL,
              authenticatedUsersOnly: true,
            }),
            portal(),
          ]
        : [portal()],
    }),
    expo(),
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
