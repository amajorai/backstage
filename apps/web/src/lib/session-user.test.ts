import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";

process.env.NEXT_PUBLIC_SERVER_URL ??= "http://localhost:3001";
const { sessionUserId } = await import("./session-user");

const asked: { headers: Headers; url: string }[] = [];
let answer: () => Promise<Response>;
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      asked.push({ headers: new Headers(init?.headers), url: String(input) });
      return answer();
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);
const signedIn = () =>
  Promise.resolve(
    Response.json({ user: { email: "o@example.com", id: "user_1" } })
  );

beforeEach(() => {
  asked.length = 0;
  answer = signedIn;
});
afterAll(() => {
  fetchSpy.mockRestore();
});

const COOKIE = "better-auth.session_token=signed";

test("a visitor without a session cookie costs no request", async () => {
  for (const cookie of [null, "", "theme=dark", `not-${COOKIE}`]) {
    expect(await sessionUserId(cookie, "request-1")).toBeNull();
  }
  expect(asked).toHaveLength(0);
});

test("the account server is asked with the visitor's own cookie", async () => {
  for (const cookie of [COOKIE, `theme=dark; __Secure-${COOKIE}`]) {
    expect(await sessionUserId(cookie, "request-1")).toBe("user_1");
    const request = asked.pop();
    expect(request?.url).toEndWith("/api/auth/get-session");
    expect(request?.headers.get("cookie")).toBe(cookie);
    expect(request?.headers.get("x-request-id")).toBe("request-1");
  }
});

test("a session that is over, or no answer, is nobody", async () => {
  const answers = [
    () => Promise.resolve(Response.json(null)),
    () => Promise.resolve(Response.json({ user: { id: "" } })),
    () => Promise.resolve(Response.json({ user: { id: 7 } })),
    () =>
      Promise.resolve(Response.json({ user: { id: "a" } }, { status: 500 })),
    () => Promise.resolve(new Response("<html>")),
    () => Promise.reject(new Error("connect ECONNREFUSED")),
  ];
  for (const next of answers) {
    answer = next;
    expect(await sessionUserId(COOKIE, "request-1")).toBeNull();
  }
  expect(asked).toHaveLength(answers.length);
});
