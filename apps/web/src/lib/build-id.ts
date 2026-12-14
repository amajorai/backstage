/**
 * The build a page runs: the first 7 characters of the commit Vercel built
 * (set in next.config.ts), or "dev" for a local build. Error screens show it
 * and error reports carry it.
 */
export const BUILD_ID: string = process.env.SITE_BUILD_ID || "dev";
