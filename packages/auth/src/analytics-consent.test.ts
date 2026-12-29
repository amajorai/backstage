import { expect, mock, test } from "bun:test";

let analyticsClients = 0;
let configuration: Record<string, unknown> = {};
mock.module("posthog-node", () => ({
  PostHog: class {
    constructor() {
      analyticsClients++;
    }
  },
}));
mock.module("@backstage/db", () => ({ client: {} }));
mock.module("@backstage/env/server", () => ({
  env: {
    POSTHOG_API_KEY: "configured",
    POSTHOG_HOST: "https://analytics.example",
    CORS_ORIGIN: "https://frontend.example",
  },
}));
mock.module("better-auth", () => ({
  betterAuth: (options: Record<string, unknown>) => {
    configuration = options;
    return {};
  },
}));
mock.module("better-auth/adapters/mongodb", () => ({
  mongodbAdapter: () => ({}),
}));
test("configured analytics cannot collect server auth events without account consent", async () => {
  await import("./index");
  expect(analyticsClients).toBe(0);
  expect(configuration.databaseHooks).toBeUndefined();
  // A reset link lasts half an hour, and using it signs every device out.
  expect(configuration.emailAndPassword).toMatchObject({
    enabled: true,
    resetPasswordTokenExpiresIn: 1800,
    revokeSessionsOnPasswordReset: true,
  });
  expect(configuration.trustedOrigins).toContain("https://frontend.example");
  // The verification link is checked against the session (verification-session.ts).
  expect(
    (configuration.emailVerification as Record<string, unknown>)
      .onEmailVerification
  ).toBeFunction();
});
test("only the website is trusted and no phone app plugin is loaded", async () => {
  await import("./index");
  expect(configuration.trustedOrigins).toEqual(["https://frontend.example"]);
  const plugins = configuration.plugins as { id: string }[];
  expect(plugins.map((plugin) => plugin.id)).not.toContain("expo");
});
