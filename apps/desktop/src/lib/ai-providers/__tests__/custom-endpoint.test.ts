import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createCustomEndpoint } from "../custom-endpoint";

const RUST_DIR = join(import.meta.dir, "../../../../src-tauri/src");
const RUST_COMMANDS = readFileSync(
  join(RUST_DIR, "provider_http/custom_endpoint.rs"),
  "utf8"
);
const RUST_LIB = readFileSync(join(RUST_DIR, "lib.rs"), "utf8");

type Answer = "allow" | "cancel" | "busy" | "storage" | Error;

/**
 * Stands in for the Rust side: it keeps one allowed origin and answers a new
 * one with what the user would click. It records every command it was sent.
 */
const fakeRust = (initial: unknown = null, answer: Answer = "allow") => {
  let stored: unknown = initial;
  const calls: { args: Record<string, unknown>; command: string }[] = [];
  const invoke = (command: string, args: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === "provider_http_custom_endpoint") {
      return Promise.resolve(stored);
    }
    if (command === "provider_http_forget_custom_endpoint") {
      stored = null;
      return Promise.resolve(null);
    }
    if (command === "provider_http_allow_custom_endpoint") {
      const origin = new URL(String(args.baseUrl)).origin;
      if (stored === origin) {
        return Promise.resolve(origin);
      }
      if (answer instanceof Error) {
        return Promise.reject(answer);
      }
      if (answer === "cancel") {
        return Promise.reject("provider_http:not_allowed");
      }
      if (answer === "busy" || answer === "storage") {
        return Promise.reject(`provider_http:${answer}`);
      }
      stored = origin;
      return Promise.resolve(origin);
    }
    return Promise.reject(new Error(`unexpected ${command}`));
  };
  return { invoke, calls, stored: () => stored };
};

describe("custom endpoint", () => {
  test("the commands it calls are the ones Rust registers", () => {
    for (const command of [
      "provider_http_custom_endpoint",
      "provider_http_allow_custom_endpoint",
      "provider_http_forget_custom_endpoint",
    ]) {
      expect(RUST_COMMANDS).toContain(`fn ${command}(`);
      expect(RUST_LIB).toContain(`provider_http::custom_endpoint::${command},`);
    }
    // Tauri hands `baseUrl` to the Rust argument `base_url`.
    expect(RUST_COMMANDS).toContain("base_url: String,");
  });

  test("a new origin is allowed by Rust, and the yes is remembered there", async () => {
    const rust = fakeRust();
    const endpoint = createCustomEndpoint(rust.invoke);
    expect(await endpoint.approvedCustomOrigin()).toBeNull();
    const verdict = await endpoint.allowCustomEndpoint(
      "  https://llm.example.com:8443/v1/  "
    );
    expect(verdict).toEqual({
      ok: true,
      origin: "https://llm.example.com:8443",
    });
    expect(rust.calls.at(-1)).toEqual({
      command: "provider_http_allow_custom_endpoint",
      args: { baseUrl: "https://llm.example.com:8443/v1/" },
    });
    expect(await endpoint.approvedCustomOrigin()).toBe(
      "https://llm.example.com:8443"
    );
  });

  test("the window stores nothing itself", async () => {
    const rust = fakeRust();
    const endpoint = createCustomEndpoint(rust.invoke);
    await endpoint.allowCustomEndpoint("https://llm.example.com/v1");
    await endpoint.approvedCustomOrigin();
    await endpoint.forgetCustomEndpoint();
    for (const call of rust.calls) {
      expect(call.command.startsWith("provider_http_")).toBe(true);
    }
  });

  test("a no, a busy dialog or storage that is off allows nothing", async () => {
    const cases: [Answer, string][] = [
      ["cancel", "was not allowed"],
      ["busy", "already asking"],
      ["storage", "secure storage"],
      [new Error("backend text with https://llm.example.com/v1"), "Try again"],
    ];
    for (const [answer, words] of cases) {
      const rust = fakeRust(null, answer);
      const endpoint = createCustomEndpoint(rust.invoke);
      const verdict = await endpoint.allowCustomEndpoint(
        "https://llm.example.com/v1"
      );
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) {
        expect(verdict.reason).toContain(words);
        // Backend text is never passed on.
        expect(verdict.reason).not.toContain("backend text");
        expect(verdict.reason).not.toContain("/v1");
      }
      expect(rust.stored()).toBeNull();
    }
  });

  test("only the origin that was asked for counts as a yes", async () => {
    for (const answer of [true, null, "", "https://other.example.com", {}]) {
      const endpoint = createCustomEndpoint(() => Promise.resolve(answer));
      const verdict = await endpoint.allowCustomEndpoint(
        "https://llm.example.com/v1"
      );
      expect(verdict.ok).toBe(false);
    }
  });

  test("an address that breaks the rules is refused without asking Rust", async () => {
    for (const bad of [
      "http://llm.example.com/v1",
      "https://user:pw@llm.example.com/v1",
      "https://llm.example.com/v1?key=1",
      "ftp://llm.example.com/v1",
      "not a url",
      "",
    ]) {
      const rust = fakeRust();
      const endpoint = createCustomEndpoint(rust.invoke);
      const verdict = await endpoint.allowCustomEndpoint(bad);
      expect(verdict.ok).toBe(false);
      expect(rust.calls).toEqual([]);
    }
  });

  test("a changed origin is asked again and replaces the old one", async () => {
    const rust = fakeRust("https://llm.example.com");
    const endpoint = createCustomEndpoint(rust.invoke);
    const verdict = await endpoint.allowCustomEndpoint(
      "https://other.example.com/v1"
    );
    expect(verdict).toEqual({ ok: true, origin: "https://other.example.com" });
    expect(await endpoint.approvedCustomOrigin()).toBe(
      "https://other.example.com"
    );
  });

  test("forgetting withdraws the permission", async () => {
    const rust = fakeRust("https://llm.example.com");
    const endpoint = createCustomEndpoint(rust.invoke);
    await endpoint.forgetCustomEndpoint();
    expect(await endpoint.approvedCustomOrigin()).toBeNull();
  });

  test("an answer that is not a clean origin counts as no permission", async () => {
    for (const stored of [
      "https://llm.example.com/v1",
      "https://llm.example.com/",
      "https://LLM.example.com",
      "http://llm.example.com",
      "llm.example.com",
      "",
      42,
      null,
      undefined,
      { origin: "https://llm.example.com" },
    ]) {
      const endpoint = createCustomEndpoint(fakeRust(stored).invoke);
      expect(await endpoint.approvedCustomOrigin()).toBeNull();
    }
    const endpoint = createCustomEndpoint(
      fakeRust("https://llm.example.com:8443").invoke
    );
    expect(await endpoint.approvedCustomOrigin()).toBe(
      "https://llm.example.com:8443"
    );
  });
});
