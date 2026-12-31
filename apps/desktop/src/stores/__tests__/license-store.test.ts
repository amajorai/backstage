import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { isUpdateWindowExpired, useLicenseStore } = await import(
  "@/stores/use-license-store"
);
const { POLAR_CONFIG } = await import("@/lib/polar-config");

type ValidatedLicenseData = NonNullable<
  ReturnType<typeof useLicenseStore.getState>["validatedData"]
>;

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const LICENSE_FILE = "license.json";
const DEVICE_LABEL = /^(Windows PC|Mac|Linux PC|Computer) [2-9B-Z]{4}$/;
const ENDPOINT = `${POLAR_CONFIG.apiUrl}/v1/customer-portal/license-keys`;

// --- a fake Polar API: no network, every request is recorded ---------------

interface Request {
  body: Record<string, unknown>;
  url: string;
  version: string | null;
}
type Reply = Response | (() => Response) | Error;
const requests: Request[] = [];
const replies = new Map<string, Reply>();
const reply = (path: string, value: Reply) => {
  replies.set(`${ENDPOINT}/${path}`, value);
};
const json = (status: number, body: unknown, statusText = "") =>
  new Response(JSON.stringify(body), {
    status,
    statusText,
    // Polar names the version on every reply of a version it still serves.
    headers: { "Content-Type": "application/json", "Polar-Version": "2026-10" },
  });
const fakeFetch = (
  url: string,
  init: { body: string; headers: Record<string, string> }
) => {
  const version = new Headers(init.headers).get("Polar-Version");
  requests.push({ url, body: JSON.parse(init.body), version });
  const value = replies.get(url);
  if (value instanceof Error) {
    return Promise.reject(value);
  }
  if (!value) {
    return Promise.reject(new TypeError(`no reply for ${url}`));
  }
  return Promise.resolve(typeof value === "function" ? value() : value);
};
const globals = globalThis as Record<string, unknown>;
const savedFetch = globals.fetch;
beforeAll(() => {
  globals.fetch = fakeFetch;
});
afterAll(() => {
  globals.fetch = savedFetch;
});

const initial = useLicenseStore.getState();
const store = () => useLicenseStore.getState();
const saved = () => fake.storeFiles.get(LICENSE_FILE) ?? new Map();

afterEach(() => {
  useLicenseStore.setState(initial, true);
  fake.reset();
  requests.length = 0;
  replies.clear();
  setSystemTime();
});

const polarKey = (overrides: Record<string, unknown> = {}) => ({
  id: "lk_1",
  key: "KEY-123",
  display_key: "****-123",
  status: "granted",
  customer_id: "cus_1",
  customer: { email: "buyer@example.com", name: "Buyer" },
  expires_at: "2027-06-01T00:00:00Z",
  usage: 1,
  limit_usage: 3,
  ...overrides,
});

const cached = (validatedAt: number): ValidatedLicenseData => ({
  id: "lk_1",
  key: "KEY-123",
  displayKey: "****-123",
  status: "granted",
  customerId: "cus_1",
  customerEmail: "buyer@example.com",
  customerName: "Buyer",
  expiresAt: null,
  usage: 1,
  limitUsage: 3,
  activationId: "act_1",
  validatedAt,
});

const storeLicense = (cache?: ValidatedLicenseData) => {
  const values = new Map<string, unknown>([
    ["license_key", "KEY-123"],
    ["activation_id", "act_1"],
  ]);
  if (cache) {
    values.set("validated_data_cache", cache);
  }
  fake.storeFiles.set(LICENSE_FILE, values);
};

const UNLICENSED = {
  isValidated: false,
  isValidating: false,
  usingCachedValidation: false,
  licenseKey: null,
  validatedData: null,
};

describe("validateLicense (activation)", () => {
  test("activates the key, stores key, activation and data, and marks the app licensed", async () => {
    setSystemTime(new Date(NOW));
    reply("activate", json(200, { id: "act_9", license_key: polarKey() }));

    expect(await store().validateLicense("KEY-123")).toBe(true);

    expect(requests).toEqual([
      {
        url: `${ENDPOINT}/activate`,
        body: {
          key: "KEY-123",
          organization_id: POLAR_CONFIG.organizationId,
          // The kind of system and a random code, nothing private.
          label: expect.stringMatching(DEVICE_LABEL),
        },
        version: "2026-10",
      },
    ]);
    const expected: ValidatedLicenseData = {
      id: "lk_1",
      key: "KEY-123",
      displayKey: "****-123",
      status: "granted",
      customerId: "cus_1",
      customerEmail: "buyer@example.com",
      customerName: "Buyer",
      expiresAt: "2027-06-01T00:00:00Z",
      usage: 1,
      limitUsage: 3,
      activationId: "act_9",
      validatedAt: NOW,
    };
    expect(store()).toMatchObject({
      isValidated: true,
      isValidating: false,
      usingCachedValidation: false,
      licenseKey: "KEY-123",
      validatedData: expected,
      error: null,
    });
    expect(Object.fromEntries(saved())).toEqual({
      license_key: "KEY-123",
      activation_id: "act_9",
      validated_data_cache: expected,
    });
  });

  test("a key without an update window or customer details is still a license", async () => {
    reply(
      "activate",
      json(200, {
        id: "act_9",
        license_key: polarKey({ expires_at: undefined, customer: undefined }),
      })
    );
    expect(await store().validateLicense("KEY-123")).toBe(true);
    expect(store().validatedData).toMatchObject({
      expiresAt: null,
      customerEmail: undefined,
      customerName: undefined,
    });
  });

  const failures: [string, Reply, string][] = [
    ["unknown key", json(404, {}), "License key not found"],
    [
      "key used on another device",
      json(403, {}),
      "This license is already activated on another device. Deactivate it from your account portal first, then try again.",
    ],
    [
      "key past its update window",
      json(403, { detail: "License key has expired." }),
      "The update period of this license has ended, so it can't be activated on a new device. Renew your updates, then try again.",
    ],
    [
      "key revoked before activation",
      json(403, { detail: "License key is no longer active." }),
      "This license is no longer active.",
    ],
    [
      "validation detail from the server",
      json(422, { detail: [{ msg: "Key has expired" }] }),
      "Key has expired",
    ],
    ["422 without detail", json(422, {}), "Invalid license key"],
    [
      "server error",
      json(502, {}, "Bad Gateway"),
      "Activation failed: Bad Gateway",
    ],
    [
      "revoked key",
      json(200, { id: "a", license_key: polarKey({ status: "revoked" }) }),
      "License is revoked",
    ],
    ["reply without a license", json(200, { id: "a" }), "License is invalid"],
    ["no connection", new TypeError("Failed to fetch"), "Failed to fetch"],
  ];
  for (const [name, response, message] of failures) {
    test(`${name}: reports "${message}" and stores nothing`, async () => {
      reply("activate", response);
      expect(await store().validateLicense("KEY-123")).toBe(false);
      expect(store()).toMatchObject({ ...UNLICENSED, error: message });
      expect(fake.storeFiles.has(LICENSE_FILE)).toBe(false);
    });
  }

  test("a failed activation also drops a license that was active before", async () => {
    useLicenseStore.setState({
      isValidated: true,
      licenseKey: "OLD",
      validatedData: cached(NOW),
    });
    reply("activate", json(404, {}));
    await store().validateLicense("NEW");
    expect(store()).toMatchObject(UNLICENSED);
  });
});

describe("loadStoredLicense", () => {
  test("without a stored key it stays unlicensed and asks no server", async () => {
    await store().loadStoredLicense();
    expect(store()).toMatchObject({ ...UNLICENSED, error: null });
    expect(requests).toEqual([]);
  });

  test("a key without its activation id counts as no license", async () => {
    fake.storeFiles.set(LICENSE_FILE, new Map([["license_key", "KEY-123"]]));
    await store().loadStoredLicense();
    expect(store().isValidated).toBe(false);
    expect(requests).toEqual([]);
  });

  test("a stored license that the server confirms is active and its cache is refreshed", async () => {
    setSystemTime(new Date(NOW));
    storeLicense(cached(NOW - 5 * DAY));
    reply("validate", json(200, polarKey({ usage: 2 })));

    await store().loadStoredLicense();

    expect(requests[0]).toEqual({
      url: `${ENDPOINT}/validate`,
      body: {
        key: "KEY-123",
        organization_id: POLAR_CONFIG.organizationId,
        activation_id: "act_1",
      },
      version: "2026-10",
    });
    expect(store()).toMatchObject({
      isValidated: true,
      usingCachedValidation: false,
      licenseKey: "KEY-123",
      error: null,
    });
    expect(store().validatedData).toMatchObject({
      usage: 2,
      activationId: "act_1",
      validatedAt: NOW,
    });
    expect(saved().get("validated_data_cache")).toEqual(store().validatedData);
    expect(saved().get("license_key")).toBe("KEY-123");
  });

  const rejections: [string, Reply, string][] = [
    ["key no longer exists", json(404, {}), "License key not found"],
    [
      "server says the request is invalid",
      json(422, { detail: [{ msg: "Activation deactivated" }] }),
      "Activation deactivated",
    ],
    [
      "key was revoked",
      json(404, { detail: "License key is no longer active." }),
      "License key not found",
    ],
    [
      "license was revoked",
      json(200, polarKey({ status: "revoked" })),
      "License is revoked",
    ],
  ];
  for (const [name, response, message] of rejections) {
    test(`${name}: clears the stored key, activation and cache`, async () => {
      setSystemTime(new Date(NOW));
      storeLicense(cached(NOW - DAY));
      reply("validate", response);

      await store().loadStoredLicense();

      expect(store()).toMatchObject({ ...UNLICENSED, error: message });
      expect([...saved().keys()]).toEqual([]);
    });
  }

  test("offline with a recent cache keeps the app licensed from the cache", async () => {
    setSystemTime(new Date(NOW));
    storeLicense(cached(NOW - 29 * DAY));
    reply("validate", new TypeError("Failed to fetch"));

    await store().loadStoredLicense();

    expect(store()).toMatchObject({
      isValidated: true,
      isValidating: false,
      usingCachedValidation: true,
      licenseKey: "KEY-123",
      validatedData: cached(NOW - 29 * DAY),
      error: null,
    });
    // The stored license is kept for the next online start.
    expect(saved().get("activation_id")).toBe("act_1");
  });

  test("a server error is transient too and falls back to the cache", async () => {
    setSystemTime(new Date(NOW));
    storeLicense(cached(NOW - DAY));
    reply("validate", json(503, {}, "Service Unavailable"));
    await store().loadStoredLicense();
    expect(store().usingCachedValidation).toBe(true);
    expect(store().isValidated).toBe(true);
  });

  test("offline with a cache older than 30 days is unlicensed but keeps the stored key", async () => {
    setSystemTime(new Date(NOW));
    storeLicense(cached(NOW - 30 * DAY));
    reply("validate", json(500, {}, "Internal Server Error"));

    await store().loadStoredLicense();

    expect(store()).toMatchObject({
      ...UNLICENSED,
      error: "Validation failed (transient): Internal Server Error",
    });
    expect(saved().get("license_key")).toBe("KEY-123");
  });

  test("offline without any cache is unlicensed", async () => {
    storeLicense();
    reply("validate", new TypeError("Failed to fetch"));
    await store().loadStoredLicense();
    expect(store()).toMatchObject({ ...UNLICENSED, error: "Failed to fetch" });
  });

  // Polar refuses a key with 404. The others come from a rate limit or from a
  // proxy on the way, and say nothing about the license.
  test.each([
    [401, "Unauthorized"],
    [403, "Forbidden"],
    [407, "Proxy Authentication Required"],
    [408, "Request Timeout"],
    [429, "Too Many Requests"],
  ])("a %i keeps the stored license and uses the cache", async (status, text) => {
    setSystemTime(new Date(NOW));
    storeLicense(cached(NOW - DAY));
    reply("validate", json(status, {}, text));
    await store().loadStoredLicense();
    expect(store().usingCachedValidation).toBe(true);
    expect(store().isValidated).toBe(true);
    expect(saved().get("license_key")).toBe("KEY-123");
  });
});

describe("clearLicense", () => {
  test("deactivates this device, forgets the stored license and resets the state", async () => {
    reply("activate", json(200, { id: "act_9", license_key: polarKey() }));
    await store().validateLicense("KEY-123");
    reply("deactivate", new Response(null, { status: 204 }));

    await store().clearLicense();

    expect(requests.at(-1)).toEqual({
      url: `${ENDPOINT}/deactivate`,
      body: {
        key: "KEY-123",
        organization_id: POLAR_CONFIG.organizationId,
        activation_id: "act_9",
      },
      version: "2026-10",
    });
    expect([...saved().keys()]).toEqual([]);
    expect(store()).toMatchObject({ ...UNLICENSED, error: null });
  });

  test("a failed deactivation request keeps the license on this device", async () => {
    reply("activate", json(200, { id: "act_9", license_key: polarKey() }));
    await store().validateLicense("KEY-123");
    reply("deactivate", new TypeError("Failed to fetch"));

    expect(await store().clearLicense()).toBe(false);

    expect(saved().get("activation_id")).toBe("act_9");
    expect(store().isValidated).toBe(true);
  });

  test("without an active license nothing is sent to the server", async () => {
    await store().clearLicense();
    expect(requests).toEqual([]);
    expect(store().isValidated).toBe(false);
  });
});

describe("license gate and update window", () => {
  test("the activation overlay opens and closes", () => {
    store().openLicenseGate();
    expect(store().gateOpen).toBe(true);
    store().closeLicenseGate();
    expect(store().gateOpen).toBe(false);
  });

  test("closing the overlay resumes what opened it, once", () => {
    let resumed = 0;
    store().openLicenseGate(() => {
      resumed += 1;
    });
    expect(resumed).toBe(0);
    store().closeLicenseGate();
    expect(resumed).toBe(1);
    // A later open without a resume does not replay the old one
    store().openLicenseGate();
    store().closeLicenseGate();
    expect(resumed).toBe(1);
  });

  test("free users need the watermark, licensed users on a covered version do not", async () => {
    const { isWatermarkRequired } = await import("@/lib/watermark-entitlement");
    const { useVersionGateStore } = await import(
      "@/stores/use-version-gate-store"
    );
    useLicenseStore.setState({ isValidated: false });
    expect(isWatermarkRequired()).toBe(true);
    useLicenseStore.setState({ isValidated: true });
    expect(isWatermarkRequired()).toBe(false);
    // A version newer than the update window works like the free one
    useVersionGateStore.getState().setGate("2.0.0", "1.5.0");
    expect(isWatermarkRequired()).toBe(true);
    useVersionGateStore.getState().clearGate();
    expect(isWatermarkRequired()).toBe(false);
    useLicenseStore.setState({ isValidated: false });
  });

  test("the update window has passed only after its end date", () => {
    setSystemTime(new Date(NOW));
    const at = (expiresAt: string | null) => ({ ...cached(NOW), expiresAt });
    expect(isUpdateWindowExpired(at(null))).toBe(false);
    expect(isUpdateWindowExpired(at(new Date(NOW + DAY).toISOString()))).toBe(
      false
    );
    expect(isUpdateWindowExpired(at(new Date(NOW - 1).toISOString()))).toBe(
      true
    );
  });
});
