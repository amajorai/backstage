import "@backstage/env/web";
import type { NextConfig } from "next";

// The account server (apps/server: better-auth) runs on its own host. The site
// proxies /api/auth to it, so the session cookie belongs to this origin and the
// dashboard can read it on the server. NEXT_PUBLIC_SERVER_URL is then this
// site's own address.
const ACCOUNT_SERVER_ORIGIN = (
  process.env.ACCOUNT_SERVER_ORIGIN || "https://backstage-api.amajor.ai"
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  typedRoutes: true,
  reactCompiler: true,
  rewrites: () =>
    Promise.resolve([
      {
        source: "/api/auth/:path*",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/auth/:path*`,
      },
    ]),
};

export default nextConfig;
