import { afterAll, expect, test } from "bun:test";
import { file, serve, sleep } from "bun";
import { bridgeClient, CALL_LIMIT_MS } from "./bridge-client.js";

const TOOLS = ["image", "style", "video"];
const TOOLS_FOLDER = new URL(
  "../../../apps/desktop/src-tauri/tools/",
  import.meta.url
);
const TIMEOUT = /"timeoutMs": (\d+)/g;
const SLOW_MS = 300;
const token = "a".repeat(43);
let calls = 0;
const server = serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    calls++;
    if (request.headers.get("Authorization") !== `Bearer ${token}`) {
      return new Response(null, { status: 401 });
    }
    return Response.json({ tools: [], path: new URL(request.url).pathname });
  },
});
afterAll(() => server.stop(true));
test("only configured local bridge requests send the shared credential", async () => {
  expect(() => bridgeClient(server.url.href, undefined)).toThrow(
    "configuration"
  );
  expect(() => bridgeClient("https://attacker.example", token)).toThrow(
    "local HTTP"
  );
  expect(() =>
    bridgeClient("http://127.0.0.1@attacker.example", token)
  ).toThrow("local HTTP");
  expect(calls).toBe(0);
  const request = bridgeClient(server.url.href, token);
  const post = (method: string) =>
    request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
    });
  const listed = await post("tools/list");
  expect(listed.status).toBe(200);
  expect(((await listed.json()) as { path: string }).path).toBe("/mcp");
  expect((await post("tools/call")).status).toBe(200);
  expect(calls).toBe(2);
});

test("a slow answer is waited for, up to the limit", async () => {
  const slow = serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async () => {
      await sleep(SLOW_MS);
      return Response.json({ done: true });
    },
  });
  const init = { body: "{}", method: "POST" } as const;
  try {
    const patient = bridgeClient(slow.url.href, token);
    expect(await (await patient("/mcp", init)).json()).toEqual({ done: true });
    const hurried = bridgeClient(slow.url.href, token, SLOW_MS / 10);
    await expect(hurried("/mcp", init)).rejects.toThrow();
  } finally {
    slow.stop(true);
  }
});

test("no tool may run longer than the limit", async () => {
  for (const name of TOOLS) {
    const url = new URL(`${name}.json`, TOOLS_FOLDER);
    const limits: number[] = [];
    for (const [, ms] of (await file(url).text()).matchAll(TIMEOUT)) {
      limits.push(Number(ms));
    }
    expect(limits.length).toBeGreaterThan(0);
    expect(Math.max(...limits)).toBeLessThan(CALL_LIMIT_MS);
  }
});
