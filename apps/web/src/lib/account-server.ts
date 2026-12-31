/**
 * The account server (apps/server) runs on its own host. The site proxies
 * some addresses to it (next.config.ts) and hands it the error lines to keep.
 */
export const ACCOUNT_SERVER_ORIGIN = (
  process.env.ACCOUNT_SERVER_ORIGIN || "https://backstage-api.amajor.ai"
).replace(/\/+$/, "");
