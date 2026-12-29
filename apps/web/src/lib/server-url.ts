/**
 * The account server's address, as the browser calls it. It is read straight
 * from the build: next.config.ts has checked it by then (@backstage/env/web),
 * and the code that checks would add 40 KB to the sign-in page.
 */
export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL;
