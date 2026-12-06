import { env } from "@backstage/env/server";
import { Polar } from "@polar-sh/sdk";

export const polarClient = new Polar({
  accessToken: env.POLAR_ACCESS_TOKEN,
  // The same switch the Polar routes in apps/server read (routes/polar/shared.ts).
  server: env.POLAR_ENV === "sandbox" ? "sandbox" : "production",
});
