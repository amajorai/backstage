import { expect, test } from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";
// The other test file here replaces "better-auth" with a stub for the whole
// run, so this one takes the real library by its second entry point.
import { betterAuth } from "better-auth/minimal";
import { requireOwnSession } from "./verification-session";

const SITE = "https://site.test";
const SIGN_IN = `${SITE}/login?verify=sign-in`;
const store: Record<string, Record<string, unknown>[]> = {
  user: [],
  session: [],
  account: [],
  verification: [],
};
const links = new Map<string, string>();
const auth = betterAuth({
  baseURL: SITE,
  secret: "test-secret-test-secret-test-secret",
  database: memoryAdapter(store),
  emailAndPassword: { enabled: true },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: ({ user, url }) => {
      links.set(user.email, url);
      return Promise.resolve();
    },
    onEmailVerification: requireOwnSession(
      (headers) => auth.api.getSession({ headers }),
      SIGN_IN
    ),
  },
});

/** Signs up and returns the cookies of the session that sign-up starts. */
async function signUp(email: string): Promise<string> {
  const response = await auth.handler(
    new Request(`${SITE}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE },
      body: JSON.stringify({ email, password: "chosen-by-whoever", name: "N" }),
    })
  );
  if (response.status !== 200) {
    throw new Error(`Sign-up answered ${response.status}`);
  }
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

const openLink = (email: string, cookie?: string) =>
  auth.handler(
    new Request(links.get(email) ?? "", {
      headers: cookie ? { cookie } : {},
    })
  );

const verified = (email: string) =>
  store.user.find((user) => user.email === email)?.emailVerified;

test("the link in the mail verifies only in a browser signed in as that account", async () => {
  // A stranger signs up with the owner's address and keeps that session.
  const strangerAsOwner = await signUp("owner@example.com");
  const someoneElse = await signUp("other@example.com");
  expect(links.get("owner@example.com")).toContain("/verify-email?token=");

  // The owner opens the mail: their browser has no session of that account.
  const signedOut = await openLink("owner@example.com");
  expect(signedOut.status).toBe(302);
  expect(signedOut.headers.get("location")).toBe(SIGN_IN);
  expect(verified("owner@example.com")).toBe(false);

  // A browser signed in as a different account does not count either.
  const wrongAccount = await openLink("owner@example.com", someoneElse);
  expect(wrongAccount.headers.get("location")).toBe(SIGN_IN);
  expect(verified("owner@example.com")).toBe(false);

  // The browser that made the account and can read the mail does verify.
  const sameAccount = await openLink("owner@example.com", strangerAsOwner);
  expect(sameAccount.headers.get("location")).not.toBe(SIGN_IN);
  expect(verified("owner@example.com")).toBe(true);
  expect(verified("other@example.com")).toBe(false);
});
