import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROVIDERS } from "../catalog";
import {
  checkProviderUrl,
  customEndpointOrigin,
  LOCAL_ORIGINS,
  LOOPBACK_HOSTS,
  MAX_URL_LENGTH,
  PROVIDER_HOSTS,
} from "../provider-hosts";
import { resolveBaseUrl } from "../sdk";

// Not a real key. It only has to be findable in anything that leaks it.
const SECRET = "sk-test-HOSTS-0123456789-not-a-real-key";

const RUST_DIR = join(
  import.meta.dir,
  "../../../../src-tauri/src/provider_http"
);
const RUST_HOSTS = readFileSync(join(RUST_DIR, "hosts.rs"), "utf8");

interface SharedCases {
  cases: { kind: "provider" | "local" | "custom" | null; url: string }[];
  customOrigin: string;
  endpoints: { baseUrl: string; origin: string | null }[];
}
const SHARED: SharedCases = JSON.parse(
  readFileSync(join(RUST_DIR, "cases.json"), "utf8")
);

/** The string list of a Rust `const NAME: &[&str] = &[ ... ];`. */
const rustList = (name: string): string[] => {
  const start = RUST_HOSTS.indexOf(`const ${name}: &[&str] = &[`);
  if (start < 0) {
    throw new Error(`no Rust list ${name}`);
  }
  const end = RUST_HOSTS.indexOf("];", start);
  const body = RUST_HOSTS.slice(RUST_HOSTS.indexOf("&[", start + 20), end);
  return [...body.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
};

describe("host allow list", () => {
  test("the shared cases are classified here as in the Rust test", () => {
    expect(SHARED.cases.length).toBeGreaterThan(40);
    for (const entry of SHARED.cases) {
      const verdict = checkProviderUrl(entry.url, SHARED.customOrigin);
      const got = verdict.ok ? verdict.kind : null;
      expect(`${entry.url} => ${got}`).toBe(`${entry.url} => ${entry.kind}`);
    }
  });

  test("the Rust allow list is the same list", () => {
    expect(rustList("PROVIDER_HOSTS")).toEqual([...PROVIDER_HOSTS]);
    expect(rustList("LOCAL_ORIGINS")).toEqual([...LOCAL_ORIGINS]);
    expect(rustList("LOOPBACK_HOSTS")).toEqual([...LOOPBACK_HOSTS]);
    expect(RUST_HOSTS).toContain(
      `const MAX_URL_BYTES: usize = ${MAX_URL_LENGTH};`
    );
  });

  test("every provider of the catalog can be reached at its own API root", () => {
    const endpoints = {
      azure: { resourceName: "my-resource" },
      bedrock: { region: "eu-central-1" },
    };
    for (const provider of PROVIDERS) {
      if (provider.id === "custom") {
        continue;
      }
      const baseUrl = resolveBaseUrl(provider, endpoints);
      expect(baseUrl).not.toBeNull();
      const verdict = checkProviderUrl(`${baseUrl}/models`, null);
      expect(`${provider.id}: ${verdict.ok}`).toBe(`${provider.id}: true`);
      if (verdict.ok) {
        expect(verdict.kind).toBe(
          provider.authKind === "local" ? "local" : "provider"
        );
      }
    }
  });

  test("an Azure resource or Bedrock region typed to point elsewhere is refused", () => {
    const azure = PROVIDERS.find((provider) => provider.id === "azure");
    const bedrock = PROVIDERS.find((provider) => provider.id === "bedrock");
    if (!(azure && bedrock)) {
      throw new Error("catalog lost azure or bedrock");
    }
    for (const resourceName of [
      "evil.example/x#",
      "evil.example:443/x?",
      "a.b",
      "x@evil.example/",
    ]) {
      const baseUrl = resolveBaseUrl(azure, { azure: { resourceName } });
      expect(checkProviderUrl(`${baseUrl}/models`, null).ok).toBe(false);
    }
    for (const region of [
      "us-east-1.evil.example/x#",
      "evil.example/#",
      "us-east-1@evil.example/",
    ]) {
      const baseUrl = resolveBaseUrl(bedrock, { bedrock: { region } });
      expect(checkProviderUrl(`${baseUrl}/model/m/converse`, null).ok).toBe(
        false
      );
    }
  });

  test("an Azure resource name is one DNS label of at most 63 characters", () => {
    const longest = `https://${"a".repeat(63)}.openai.azure.com/openai`;
    const tooLong = `https://${"a".repeat(64)}.openai.azure.com/openai`;
    expect(checkProviderUrl(longest, null).ok).toBe(true);
    expect(checkProviderUrl(tooLong, null).ok).toBe(false);
  });

  test("a refusal names the host and nothing else of the address", () => {
    const verdict = checkProviderUrl(
      `https://evil.example/v1/models?key=${SECRET}`,
      null
    );
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toContain("evil.example");
      expect(verdict.reason).not.toContain(SECRET);
      expect(verdict.reason).not.toContain("/v1/models");
    }
  });
});

describe("custom endpoint address rules", () => {
  test("the shared addresses give the origin Rust computes", () => {
    expect(SHARED.endpoints.length).toBeGreaterThan(20);
    for (const entry of SHARED.endpoints) {
      const verdict = customEndpointOrigin(entry.baseUrl);
      const got = verdict.ok ? verdict.origin : null;
      const shown = entry.baseUrl.slice(0, 60);
      expect(`${shown} => ${got}`).toBe(`${shown} => ${entry.origin}`);
    }
  });

  test("https anywhere, plain http only on this computer", () => {
    const allowed: [string, string][] = [
      ["https://llm.example.com/v1", "https://llm.example.com"],
      ["  https://llm.example.com:8443/v1/  ", "https://llm.example.com:8443"],
      ["https://192.168.1.20/v1", "https://192.168.1.20"],
      ["http://localhost:8080/v1", "http://localhost:8080"],
      ["http://127.0.0.1:5000", "http://127.0.0.1:5000"],
      ["http://[::1]:8000/v1", "http://[::1]:8000"],
    ];
    for (const [input, origin] of allowed) {
      expect(customEndpointOrigin(input)).toEqual({ ok: true, origin });
    }
    const refused = [
      "",
      "   ",
      "llm.example.com/v1",
      "http://llm.example.com/v1",
      "http://192.168.1.20:8080/v1",
      "http://localhost.evil.example/v1",
      "ftp://llm.example.com/v1",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@llm.example.com/v1",
      "https://user@llm.example.com/v1",
      "https://llm.example.com/v1?key=abc",
      "https://llm.example.com/v1#x",
      `https://llm.example.com/${"a".repeat(2100)}`,
    ];
    for (const input of refused) {
      const verdict = customEndpointOrigin(input);
      expect(`${input.slice(0, 40)} => ${verdict.ok}`).toBe(
        `${input.slice(0, 40)} => false`
      );
    }
  });

  test("a refusal does not repeat what was typed", () => {
    const verdict = customEndpointOrigin(
      `https://user:${SECRET}@llm.example.com/v1`
    );
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).not.toContain(SECRET);
    }
  });
});
