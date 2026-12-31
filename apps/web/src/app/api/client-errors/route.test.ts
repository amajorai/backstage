import { afterAll, afterEach, expect, mock, spyOn, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { REQUEST_ID_HEADER } from "@/lib/tracing";

process.env.NEXT_PUBLIC_SERVER_URL ??= "http://localhost:3001";

// What the route leaves for after its answer (keeping the line in the
// database) is collected and not run. A copy of the module, because bun
// changes the imported namespace in place when it mocks a module.
const earlierServer = { ...(await import("next/server")) };
const later: unknown[] = [];
mock.module("next/server", () => ({
  ...earlierServer,
  after: (task: unknown) => {
    later.push(task);
  },
}));
const { POST } = await import("./route");

const lines: Record<string, unknown>[] = [];
const keepLine = (line: unknown) => {
  lines.push(JSON.parse(String(line)));
};
const errorSpy = spyOn(console, "error").mockImplementation(keepLine);
const infoSpy = spyOn(console, "info").mockImplementation(keepLine);

const sessionCookies: string[] = [];
const kept: unknown[] = [];
let session: Response | Error = Response.json(null);
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (String(input).endsWith("/api/problems")) {
        kept.push(JSON.parse(String(init?.body)));
        return Promise.resolve(Response.json({ kept: true }));
      }
      sessionCookies.push(new Headers(init?.headers).get("cookie") ?? "");
      return session instanceof Error
        ? Promise.reject(session)
        : Promise.resolve(session.clone());
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);

afterEach(() => {
  kept.length = 0;
  later.length = 0;
  lines.length = 0;
  sessionCookies.length = 0;
  session = Response.json(null);
});
afterAll(() => {
  errorSpy.mockRestore();
  infoSpy.mockRestore();
  fetchSpy.mockRestore();
  mock.module("next/server", () => earlierServer);
});

const REPORT = {
  errorId: "ab12cd34",
  kind: "error",
  message: "Cannot read the price for owner@example.com",
  url: "https://site.test/pricing?token=private",
};

// The route counts reports per address, so each test has an address.
let address = 0;
const newVisitor = () => {
  address += 1;
  return { host: "site.test", "x-real-ip": `192.0.2.${address}` };
};
const send = (body: unknown, headers: Record<string, string> = newVisitor()) =>
  POST(
    new earlierServer.NextRequest("https://site.test/api/client-errors", {
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers,
      method: "POST",
    })
  );

test("a browser's report is logged without private text and answered with its request id", async () => {
  const response = await send(REPORT);
  expect(response.status).toBe(204);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({
    errorId: "ab12cd34",
    event: "client_error",
    level: "error",
    source: "web",
    url: "https://site.test/pricing",
  });
  expect(lines[0]?.requestId).toBe(response.headers.get(REQUEST_ID_HEADER));
  expect(JSON.stringify(lines[0])).not.toContain("owner@example.com");
  expect(JSON.stringify(lines[0])).not.toContain("private");
  expect(later).toHaveLength(1);
});

test("a missing page is a note, not an error", async () => {
  expect((await send({ ...REPORT, kind: "not_found" })).status).toBe(204);
  expect(lines[0]).toMatchObject({ event: "client_not_found", level: "info" });
});

test("another site's page may not report", async () => {
  for (const origin of ["https://attacker.test", "null"]) {
    const response = await send(REPORT, { ...newVisitor(), origin });
    expect(response.status).toBe(403);
  }
  const own = { ...newVisitor(), origin: "https://site.test" };
  expect((await send(REPORT, own)).status).toBe(204);
  expect(lines).toHaveLength(1);
});

test("text that is no report, or a too large one, is refused and not logged", async () => {
  const tooLarge = { ...REPORT, stack: "x".repeat(20_000) };
  for (const body of ["", "{", "[]", { kind: "error" }, tooLarge]) {
    expect((await send(body)).status).toBe(400);
  }
  expect(lines).toHaveLength(0);
  expect(later).toHaveLength(0);
});

test("one address may send 20 reports a minute, and others are not held up", async () => {
  const visitor = newVisitor();
  const statuses: number[] = [];
  for (let count = 0; count < 21; count += 1) {
    statuses.push((await send("{", visitor)).status);
  }
  expect(statuses).toEqual([...new Array(20).fill(400), 429]);
  expect((await send(REPORT)).status).toBe(204);
});

test("the account id comes from the session, never from the report", async () => {
  await send({ ...REPORT, userId: "someone-else" });
  expect(sessionCookies).toEqual([]);
  expect(lines[0]).not.toHaveProperty("userId");

  const cookie = "theme=dark; __Secure-better-auth.session_token=signed";
  session = Response.json({ user: { email: "o@example.com", id: "user_1" } });
  await send(REPORT, { ...newVisitor(), cookie });
  expect(sessionCookies).toEqual([cookie]);
  expect(lines[1]).toMatchObject({ userId: "user_1" });
  expect(JSON.stringify(lines[1])).not.toContain("o@example.com");
});

test("a report is still taken when the account server does not answer", async () => {
  session = new Error("connect ECONNREFUSED");
  const cookie = "better-auth.session_token=signed";
  const response = await send(REPORT, { ...newVisitor(), cookie });
  expect(response.status).toBe(204);
  expect(lines[0]).not.toHaveProperty("userId");
});

test("a desktop report's stack is kept with the lines of the source", async () => {
  const map = {
    mappings: "AAAA,UAEI",
    names: [],
    sources: ["apps/desktop/src/a.ts"],
    version: 3,
  };
  session = Response.json({
    format: 1,
    scripts: {
      "assets/a.js": gzipSync(JSON.stringify(map)).toString("base64"),
    },
    version: "2.7.0",
  });
  const response = await send({
    appVersion: "2.7.0",
    errorId: "ab12cd35",
    kind: "error",
    message: "It broke",
    os: "macOS 15.1 (aarch64)",
    page: "capture-toolbar",
    source: "desktop",
    stack: "t@tauri://localhost/assets/a.js:1:14",
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ kept: true });
  expect(kept).toEqual([{ record: lines[0] }]);
  expect(lines[0]).toMatchObject({
    event: "desktop_error",
    page: "capture-toolbar",
    stack: "t@apps/desktop/src/a.ts:3:5",
  });
});
