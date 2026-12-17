import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { useLicenseStore } = await import("@/stores/use-license-store");

const LICENSE_FILE = "license.json";
const licenseKey = {
  id: "lk_1",
  key: "KEY-123",
  display_key: "****-123",
  status: "granted",
  customer_id: "cus_1",
  expires_at: null,
  usage: 1,
  limit_usage: 3,
};

// --- a fake Polar that serves 2026-10 until `versionRemoved` ----------------

const requests: { action: string; body: string; version: string | null }[] = [];
let versionRemoved = false;
let keyExists = true;

const answer = (action: string): [number, unknown] => {
  if (!keyExists) {
    return [404, { error: "ResourceNotFound", detail: "Not found" }];
  }
  if (action === "activate") {
    return [200, { id: "act_1", license_key: licenseKey }];
  }
  return action === "validate" ? [200, licenseKey] : [204, null];
};
const fakePolar = (
  url: string,
  init: { body: string; headers: Record<string, string> }
) => {
  const action = url.split("/").at(-1) ?? "";
  const version = new Headers(init.headers).get("Polar-Version");
  requests.push({ action, body: init.body, version });
  if (version && versionRemoved) {
    // What Polar answers to a version it no longer serves: no version header.
    return Promise.resolve(
      Response.json({ detail: "Not Found" }, { status: 404 })
    );
  }
  const [status, body] = answer(action);
  return Promise.resolve(
    new Response(body ? JSON.stringify(body) : null, {
      status,
      headers: { "Polar-Version": version ?? "2027-04" },
    })
  );
};
const globals = globalThis as Record<string, unknown>;
const savedFetch = globals.fetch;
beforeAll(() => {
  globals.fetch = fakePolar;
});
afterAll(() => {
  globals.fetch = savedFetch;
});

const initial = useLicenseStore.getState();
const store = () => useLicenseStore.getState();
const savedKey = () => fake.storeFiles.get(LICENSE_FILE)?.get("license_key");
const sent = () => requests.map(({ action, version }) => [action, version]);
const storeLicense = () =>
  fake.storeFiles.set(
    LICENSE_FILE,
    new Map([
      ["license_key", "KEY-123"],
      ["activation_id", "act_1"],
    ])
  );

afterEach(() => {
  useLicenseStore.setState(initial, true);
  fake.reset();
  requests.length = 0;
  versionRemoved = false;
  keyExists = true;
});

test("activate, validate and deactivate each ask once, for version 2026-10", async () => {
  expect(await store().validateLicense("KEY-123")).toBe(true);
  await store().loadStoredLicense();
  await store().clearLicense();
  expect(sent()).toEqual([
    ["activate", "2026-10"],
    ["validate", "2026-10"],
    ["deactivate", "2026-10"],
  ]);
});

test("a key that does not exist is asked for once and cleared", async () => {
  keyExists = false;
  storeLicense();
  await store().loadStoredLicense();
  expect(sent()).toEqual([["validate", "2026-10"]]);
  expect(store().error).toBe("License key not found");
  expect(savedKey()).toBeUndefined();
});

test("after Polar removes the version, a stored license stays valid", async () => {
  versionRemoved = true;
  storeLicense();
  await store().loadStoredLicense();
  expect(sent()).toEqual([
    ["validate", "2026-10"],
    ["validate", null],
  ]);
  expect(requests[1]?.body).toBe(requests[0]?.body ?? "");
  expect(store()).toMatchObject({
    isValidated: true,
    usingCachedValidation: false,
    error: null,
  });
  expect(savedKey()).toBe("KEY-123");
});

test("after Polar removes the version, activating and deactivating still work", async () => {
  versionRemoved = true;
  expect(await store().validateLicense("KEY-123")).toBe(true);
  await store().clearLicense();
  expect(sent()).toEqual([
    ["activate", "2026-10"],
    ["activate", null],
    ["deactivate", "2026-10"],
    ["deactivate", null],
  ]);
});

test("after Polar removes the version, a key that does not exist is still rejected", async () => {
  versionRemoved = true;
  keyExists = false;
  storeLicense();
  await store().loadStoredLicense();
  expect(store()).toMatchObject({
    isValidated: false,
    error: "License key not found",
  });
  expect(savedKey()).toBeUndefined();
});
