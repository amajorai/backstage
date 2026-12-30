import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthMiddleware } from "better-auth/api";
// Another test file here replaces "better-auth" with a stub for the whole run,
// so this one takes the real library by its second entry point.
import { betterAuth } from "better-auth/minimal";
import { sendAccountVerification } from "./email-verification";
import { MAIL_DOWN } from "./mail-delivery";
import {
  dropOtherResetLinks,
  type LinkStore,
  mailResetLink,
  RESET_LINK_SECONDS,
  requireMailForLinks,
} from "./password-reset";

const SITE = "https://site.test";
const LANDING = `${SITE}/reset-password/open`;
const LINK = /https:\/\/site\.test\/api\/auth\/reset-password\/\S+/;
const MAIL_SETTINGS = {
  EMAIL_FROM: "Backstage <hello@example.com>",
  USESEND_API_KEY: "test-key",
  USESEND_URL: "https://mail.test/",
};

type Row = Record<string, unknown>;
const store = {
  user: [] as Row[],
  session: [] as Row[],
  account: [] as Row[],
  verification: [] as Row[],
};
const dropLinks: (data: { user: { id: string } }) => Promise<void> =
  dropOtherResetLinks(
    async (): Promise<LinkStore> => (await auth.$context).adapter
  );
const auth = betterAuth({
  baseURL: SITE,
  secret: "test-secret-test-secret-test-secret",
  database: memoryAdapter(store),
  emailAndPassword: {
    enabled: true,
    onPasswordReset: dropLinks,
    resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: mailResetLink(LANDING),
  },
  emailVerification: {
    sendVerificationEmail: ({ user, url }) =>
      sendAccountVerification(user, url),
  },
  hooks: { before: createAuthMiddleware(requireMailForLinks) },
});

const mails: { text: string; to: string[]; url: string }[] = [];
let mailArrived: (() => void) | undefined;
/** What the mail service answers to the check that it works. */
let check = () => new Response("[]");
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (String(input) === "https://mail.test/api/v1/domains") {
        return Promise.resolve().then(check);
      }
      mails.push({ ...JSON.parse(String(init?.body)), url: String(input) });
      mailArrived?.();
      return Promise.resolve(Response.json({ emailId: "1" }));
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);
const before = Object.keys(MAIL_SETTINGS).map(
  (name) => [name, process.env[name]] as const
);

beforeEach(() => {
  Object.assign(process.env, MAIL_SETTINGS);
  mails.length = 0;
  check = () => new Response("[]");
});
afterAll(() => {
  fetchSpy.mockRestore();
  for (const [name, value] of before) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, name);
    } else {
      process.env[name] = value;
    }
  }
});

const post = (path: string, body: Record<string, string>) =>
  auth.handler(
    new Request(`${SITE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE },
      body: JSON.stringify(body),
    })
  );
const signUp = (email: string) =>
  post("/sign-up/email", { email, password: "the-old-password", name: "Sam" });
const signIn = async (email: string, password: string) =>
  (await post("/sign-in/email", { email, password })).status;
const ask = (email: string) => post("/request-password-reset", { email });
const setPassword = (token: string, newPassword: string) =>
  post("/reset-password", { newPassword, token });

/** Asks for the mail, and returns it with the link in it. */
async function askForMail(email: string) {
  const arrived = new Promise<void>((resolve) => {
    mailArrived = resolve;
  });
  const { status } = await ask(email);
  await arrived;
  const mail = mails.at(-1);
  const link = LINK.exec(mail?.text ?? "")?.[0] ?? "";
  return { link, status, to: mail?.to, url: mail?.url };
}

/** Opens a link from a mail and returns the page it redirects to. */
async function open(link: string): Promise<URL> {
  const response = await auth.handler(new Request(link));
  return new URL(response.headers.get("location") ?? "");
}
const tokenOf = async (link: string) =>
  (await open(link)).searchParams.get("token") ?? "";

test("a link sets a new password once, ends every session and voids older links", async () => {
  const email = "sam@example.com";
  const cookie = (await signUp(email)).headers
    .getSetCookie()
    .map((part) => part.split(";")[0])
    .join("; ");
  const session = () =>
    auth.api.getSession({ headers: new Headers({ cookie }) });
  expect((await session())?.user.email).toBe(email);

  const { link: olderLink } = await askForMail(email);
  const olderToken = await tokenOf(olderLink);
  const { link, ...mail } = await askForMail(email);
  expect(mail).toEqual({
    status: 200,
    to: [email],
    url: "https://mail.test/api/v1/emails",
  });
  const page = await open(link);
  expect(`${page.origin}${page.pathname}`).toBe(LANDING);
  const token = page.searchParams.get("token") ?? "";

  expect((await setPassword(token, "short")).status).toBe(400);
  expect((await setPassword(token, "a-brand-new-password")).status).toBe(200);
  expect(await session()).toBeNull();
  expect(await signIn(email, "the-old-password")).toBe(401);
  expect(await signIn(email, "a-brand-new-password")).toBe(200);

  for (const [dead, deadToken] of [
    [link, token],
    [olderLink, olderToken],
  ] as const) {
    expect((await open(dead)).searchParams.get("error")).toBe("INVALID_TOKEN");
    const refused = await setPassword(deadToken, "somebody-elses-password");
    expect(refused.status).toBe(400);
    expect((await refused.json()).code).toBe("INVALID_TOKEN");
  }
  expect(await signIn(email, "a-brand-new-password")).toBe(200);
});

test("a link that is too old is refused", async () => {
  const email = "late@example.com";
  await signUp(email);
  const { link } = await askForMail(email);
  const token = await tokenOf(link);
  const row = store.verification.find(
    (entry) => entry.identifier === `reset-password:${token}`
  );
  const lasts = new Date(String(row?.expiresAt)).getTime() - Date.now();
  expect(lasts).toBeLessThanOrEqual(RESET_LINK_SECONDS * 1000);
  expect(lasts).toBeGreaterThan((RESET_LINK_SECONDS - 60) * 1000);
  Object.assign(row ?? {}, { expiresAt: new Date(Date.now() - 1000) });
  expect((await setPassword(token, "a-brand-new-password")).status).toBe(400);
  expect((await open(link)).searchParams.get("error")).toBe("INVALID_TOKEN");
});

test("the answer is the same with and without an account, also while mail is down", async () => {
  await signUp("known@example.com");
  const answers = async () => {
    const [known, unknown] = [
      await ask("known@example.com"),
      await ask("nobody@example.com"),
    ];
    const body = await known.text();
    expect(unknown.status).toBe(known.status);
    expect(await unknown.text()).toBe(body);
    return { body, status: known.status };
  };
  expect((await answers()).status).toBe(200);

  const outages: (() => Response)[] = [
    () => new Response(null, { status: 503 }),
    () =>
      Response.json(
        { error: { code: "FORBIDDEN", message: "Invalid API token" } },
        { status: 403 }
      ),
    () => {
      throw new TypeError("Unable to connect");
    },
  ];
  for (const outage of outages) {
    check = outage;
    const { body, status } = await answers();
    expect(status).toBe(503);
    expect(body).toContain(MAIL_DOWN);
  }
  // A key that may only send mail cannot list domains, and still works.
  check = () =>
    Response.json(
      { error: { code: "FORBIDDEN", message: "SENDING keys can only send" } },
      { status: 403 }
    );
  expect((await answers()).status).toBe(200);

  Reflect.deleteProperty(process.env, "USESEND_API_KEY");
  expect((await answers()).status).toBe(503);
});

test("a new verification link is mailed, and refused while mail is down", async () => {
  const email = "new@example.com";
  await signUp(email);
  mails.length = 0;
  const askForLink = () =>
    post("/send-verification-email", { callbackURL: "/dashboard", email });
  expect((await askForLink()).status).toBe(200);
  expect(mails.map((mail) => mail.to)).toEqual([[email]]);
  expect(mails[0]?.text).toContain("/verify-email?token=");

  check = () => new Response(null, { status: 503 });
  const refused = await askForLink();
  expect(refused.status).toBe(503);
  expect(await refused.text()).toContain(MAIL_DOWN);
  expect(mails).toHaveLength(1);
});
