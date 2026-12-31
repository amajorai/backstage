import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    // Sign-in works without it; the billing routes then answer 503.
    POLAR_ACCESS_TOKEN: z.string().min(1).optional(),
    // Polar's production API unless this says sandbox.
    POLAR_ENV: z.enum(["production", "sandbox"]).optional(),
    // Comma-separated IDs of Backstage's license key benefits. The Polar
    // organization sells other products too, so only these count as owning Backstage.
    POLAR_LICENSE_BENEFIT_IDS: z.string().min(1).optional(),
    // Cloudflare Turnstile secret for the human check on sign-up and sign-in.
    // Required when NODE_ENV is production (packages/auth refuses to start without it).
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    // Scheduled social posts (apps/server/src/social/config.ts). Without the
    // key, or without a single network, the whole feature stays hidden.
    SOCIAL_TOKEN_KEY: z.string().min(1).optional(),
    SOCIAL_BLUESKY_SERVICE: z.url().optional(),
    SOCIAL_MASTODON_SERVERS: z.string().min(1).optional(),
    SOCIAL_X_CLIENT_ID: z.string().min(1).optional(),
    SOCIAL_X_CLIENT_SECRET: z.string().min(1).optional(),
    SOCIAL_LINKEDIN_CLIENT_ID: z.string().min(1).optional(),
    SOCIAL_LINKEDIN_CLIENT_SECRET: z.string().min(1).optional(),
    SOCIAL_STORAGE_GB: z.coerce.number().positive().optional(),
    // Backstage Together (apps/server/src/together/config.ts). Without the
    // first two, and without POLAR_ACCESS_TOKEN, its routes answer 503.
    TOGETHER_BENEFIT_IDS: z.string().min(1).optional(),
    TOGETHER_SIGNING_KEY: z.string().min(1).optional(),
    TOGETHER_RELAYS: z.string().min(1).optional(),
    TOGETHER_RELAY_TOKEN: z.string().min(1).optional(),
    CORS_ORIGIN: z.url(),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    AXIOM_TOKEN: z.string().optional(),
    AXIOM_DATASET: z.string().optional(),
    AXIOM_DOMAIN: z.string().optional(),
    AXIOM_LOGS_DATASET: z.string().optional(),
    POSTHOG_API_KEY: z.string().optional(),
    POSTHOG_HOST: z.string().optional(),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
