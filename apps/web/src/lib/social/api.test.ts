import { afterAll, expect, spyOn, test } from "bun:test";

process.env.NEXT_PUBLIC_SERVER_URL ??= "http://localhost:3001";
const { isMediaGone } = await import("./api");

let answer: () => Promise<Response>;
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(() => answer(), { preconnect: globalThis.fetch.preconnect })
);
afterAll(() => {
  fetchSpy.mockRestore();
});

test("a file is gone only when the account server says so", async () => {
  answer = () => Promise.resolve(Response.json({}, { status: 404 }));
  expect(await isMediaGone("file")).toBe(true);

  // A video this browser cannot play is there all the same.
  answer = () => Promise.resolve(new Response("x", { status: 206 }));
  expect(await isMediaGone("file")).toBe(false);
  answer = () => Promise.resolve(new Response(null, { status: 502 }));
  expect(await isMediaGone("file")).toBe(false);
  answer = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await isMediaGone("file")).toBe(false);
});
