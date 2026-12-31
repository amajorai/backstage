import { beforeEach, expect, test } from "bun:test";
import { APIError } from "better-auth/api";
import { sendDownloadRouter } from "./send-download";

let admitted: boolean | Error;
let mailProblem: Error | null;
const returned: string[] = [];
const sent: [string, string][] = [];

beforeEach(() => {
  admitted = true;
  mailProblem = null;
  returned.length = 0;
  sent.length = 0;
});

const router = sendDownloadRouter(
  {
    giveBack: (email) => {
      returned.push(email);
      return Promise.resolve();
    },
    reserve: () =>
      admitted instanceof Error
        ? Promise.reject(admitted)
        : Promise.resolve(admitted),
  },
  (email, name) => {
    sent.push([email, name]);
    return mailProblem ? Promise.reject(mailProblem) : Promise.resolve();
  }
);

/** Like a real client, it tells the size; `sized: false` is one that does not. */
const ask = async (body: unknown, sized = true) => {
  const text = JSON.stringify(body);
  const response = await router.request("/", {
    body: text,
    headers: {
      "Content-Type": "application/json",
      ...(sized && { "Content-Length": String(text.length) }),
    },
    method: "POST",
  });
  const { error } = (await response.json()) as { error?: string };
  return { error, status: response.status };
};
const VISITOR = { email: "user@example.com", name: " User " };

test("a wrong, too large or refused request sends nothing", async () => {
  expect((await ask({ email: "invalid", name: "User" })).status).toBe(400);
  expect((await ask(null)).status).toBe(400);
  const large = { ...VISITOR, name: "x", padding: "x".repeat(5000) };
  expect((await ask(large)).status).toBe(413);
  expect((await ask(large, false)).status).toBeGreaterThanOrEqual(400);
  admitted = false;
  expect((await ask(VISITOR)).status).toBe(429);
  admitted = new Error("no database");
  expect((await ask(VISITOR)).status).toBe(503);
  expect(sent).toHaveLength(0);
});

test("a visitor gets one mail with their own name", async () => {
  expect((await ask(VISITOR)).status).toBe(200);
  expect(sent).toEqual([["user@example.com", "User"]]);
  expect(returned).toHaveLength(0);
});

test("a mail service that refuses is reported, and the mail does not count", async () => {
  mailProblem = new APIError("SERVICE_UNAVAILABLE", { message: "down" });
  expect(await ask(VISITOR)).toEqual({
    error: "Failed to send email",
    status: 502,
  });
  expect(returned).toEqual(["user@example.com"]);
});

test("a mail service that does not answer gets words, and the mail counts", async () => {
  mailProblem = new DOMException("too long", "TimeoutError");
  const { error, status } = await ask(VISITOR);
  expect(status).toBe(504);
  expect(error).toContain("did not answer");
  expect(returned).toHaveLength(0);
});
