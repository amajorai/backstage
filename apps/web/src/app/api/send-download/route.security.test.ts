import { afterAll, beforeEach, expect, mock, spyOn, test } from "bun:test";

const mailSettings = {
  USESEND_API_KEY: "test-only",
  USESEND_HOST: "https://mail.example",
};
const earlierSettings = Object.keys(mailSettings).map(
  (name) => [name, process.env[name]] as const
);
Object.assign(process.env, mailSettings);
let admitted: boolean;
let mailStatus: number;
let silent: boolean;
const returned: string[] = [];
const providerUrls: string[] = [];
const providerBodies: Record<string, unknown>[] = [];
// A copy: bun changes the imported namespace in place when it mocks a module.
const earlierBudget = { ...(await import("@/lib/download-email-budget")) };
mock.module("@/lib/download-email-budget", () => ({
  reserveDownloadEmail: async () => admitted,
  returnDownloadEmail: (email: string) => {
    returned.push(email);
    return Promise.resolve();
  },
}));
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    (url: string | URL | Request, init?: RequestInit) => {
      providerUrls.push(String(url));
      providerBodies.push(JSON.parse(String(init?.body)));
      if (silent) {
        return Promise.reject(new DOMException("too long", "TimeoutError"));
      }
      return Promise.resolve(
        Response.json({ ok: true }, { status: mailStatus })
      );
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);
beforeEach(() => {
  admitted = false;
  mailStatus = 200;
  silent = false;
  returned.length = 0;
  providerUrls.length = 0;
  providerBodies.length = 0;
});
afterAll(() => {
  fetchSpy.mockRestore();
  mock.module("@/lib/download-email-budget", () => earlierBudget);
  for (const [name, value] of earlierSettings) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, name);
    } else {
      process.env[name] = value;
    }
  }
});
const { POST } = await import("./route");
function request(body: unknown) {
  return new Request("https://frontend.example/api/send-download", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
test("rejected or oversized requests send nothing and delivery never subscribes the recipient", async () => {
  expect(
    (await POST(request({ email: "user@example.com", name: "User" }))).status
  ).toBe(429);
  expect((await POST(request({ email: "invalid", name: "User" }))).status).toBe(
    400
  );
  expect(
    (await POST(request({ email: "user@example.com", name: "x".repeat(5000) })))
      .status
  ).toBe(413);
  expect(providerUrls).toHaveLength(0);
  admitted = true;
  expect(
    (await POST(request({ email: "user@example.com", name: "User" }))).status
  ).toBe(200);
  expect(returned).toHaveLength(0);
  expect(providerUrls).toEqual(["https://mail.example/api/v1/emails"]);
  const [sent] = providerBodies;
  expect(sent?.to).toBe("user@example.com");
  expect(String(sent?.html)).toContain("https://backstage.amajor.ai/download");
  expect(String(sent?.text)).toContain("https://backstage.amajor.ai/download");
});
test("a mail service that refuses is reported, and the mail does not count", async () => {
  admitted = true;
  mailStatus = 500;
  const response = await POST(
    request({ email: "user@example.com", name: "User" })
  );
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "Failed to send email" });
  expect(returned).toEqual(["user@example.com"]);
});
test("a mail service that does not answer gets words, and the mail counts", async () => {
  admitted = true;
  silent = true;
  const response = await POST(
    request({ email: "user@example.com", name: "User" })
  );
  expect(response.status).toBe(504);
  const { error } = (await response.json()) as { error: string };
  expect(error).toContain("did not answer");
  expect(returned).toHaveLength(0);
});
