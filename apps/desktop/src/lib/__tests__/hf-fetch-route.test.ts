// The page `fetch` the Uhm SDK sees: GET and HEAD for Hugging Face go
// through Rust (`hfFetch`) with the caller's signal; everything else goes to
// the original `fetch` untouched.
import { describe, expect, test } from "bun:test";
import { hfRoutedFetch, installHfFetchRoute } from "@/lib/hf-fetch-route";

const MODEL_URL = "https://huggingface.co/owner/repo/resolve/main/model.bin";

type FetchArgs = [RequestInfo | URL, RequestInit | undefined];

const setup = () => {
  const original: FetchArgs[] = [];
  const routed: { url: string; signal: AbortSignal | null | undefined }[] = [];
  const fetchFn = hfRoutedFetch(
    (input, init) => {
      original.push([input, init]);
      return Promise.resolve(new Response("from the page"));
    },
    (url, init) => {
      routed.push({ url, signal: init.signal });
      return Promise.resolve(
        new Response("from rust", {
          status: 200,
          headers: { "content-length": "9" },
        })
      );
    }
  );
  return { fetchFn, original, routed };
};

describe("Hugging Face fetch route", () => {
  test("a GET for a Hugging Face file goes through Rust", async () => {
    const { fetchFn, original, routed } = setup();
    const response = await fetchFn(MODEL_URL);
    expect(await response.text()).toBe("from rust");
    expect(routed.map((call) => call.url)).toEqual([MODEL_URL]);
    expect(original).toEqual([]);
  });

  test("a URL object and a Request are routed the same way", async () => {
    const { fetchFn, routed } = setup();
    await fetchFn(new URL(MODEL_URL));
    await fetchFn(new Request(MODEL_URL));
    expect(routed.map((call) => call.url)).toEqual([MODEL_URL, MODEL_URL]);
  });

  test("the caller's abort signal reaches Rust", async () => {
    const { fetchFn, routed } = setup();
    const controller = new AbortController();
    await fetchFn(MODEL_URL, { signal: controller.signal });
    expect(routed[0]?.signal).toBe(controller.signal);
  });

  test("a HEAD keeps the status and headers but has no body", async () => {
    const { fetchFn } = setup();
    const response = await fetchFn(MODEL_URL, { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("9");
    expect(response.body).toBeNull();
  });

  test("other hosts, plain http and other methods go to the original fetch", async () => {
    const { fetchFn, original, routed } = setup();
    await fetchFn("https://events.desertant.com/api/v1/events", {
      method: "POST",
    });
    await fetchFn("http://huggingface.co/owner/repo/resolve/main/model.bin");
    await fetchFn(MODEL_URL, { method: "POST", body: "x" });
    await fetchFn("https://huggingface.co.evil.test/model.bin");
    expect(original.length).toBe(4);
    expect(routed).toEqual([]);
  });

  test("installing twice wraps the fetch once", () => {
    const first = () => Promise.resolve(new Response("page"));
    const target = { fetch: first };
    installHfFetchRoute(target);
    const once = target.fetch;
    expect(once).not.toBe(first);
    installHfFetchRoute(target);
    expect(target.fetch).toBe(once);
  });
});
