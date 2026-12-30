import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

// A license covers a fixed number of devices. These tests follow what a
// failed or silent answer from Polar does to this device's place.

const fake = await installFakeTauri();
const { useLicenseStore } = await import("@/stores/use-license-store");
const { useVersionGateStore } = await import("@/stores/use-version-gate-store");

const LICENSE_FILE = "license.json";
const KEY = "KEY-123";
const polarKey = {
  id: "lk_1",
  key: KEY,
  display_key: "****-123",
  status: "granted",
  customer_id: "cus_1",
  expires_at: null,
  usage: 1,
  limit_usage: 1,
};
const activated = { id: "act_new", license_key: polarKey };

// --- a fake Polar: no network, a reply can also never come -----------------

type Reply = [status: number, body: unknown] | "offline" | "silent" | "page";
const asked: { action: string; body: Record<string, unknown> }[] = [];
let replies: Record<string, Reply> = {};
const actions = () => asked.map((request) => request.action);

/** Never answers; ends only when the caller's own limit ends it. */
const silence = (signal?: AbortSignal | null) =>
  new Promise<Response>((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
const fakePolar = (url: string, init: RequestInit) => {
  const action = url.split("/").at(-1) ?? "";
  asked.push({ action, body: JSON.parse(String(init.body)) });
  const reply = replies[action] ?? "offline";
  if (reply === "offline") {
    return Promise.reject(new TypeError("Failed to fetch"));
  }
  if (reply === "silent") {
    return silence(init.signal);
  }
  if (reply === "page") {
    return Promise.resolve(new Response("<h1>Not found</h1>", { status: 404 }));
  }
  const [status, body] = reply;
  return Promise.resolve(
    new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { "Polar-Version": "2026-10" },
    })
  );
};

const globals = globalThis as Record<string, unknown>;
const savedFetch = globals.fetch;
const savedTimeout = AbortSignal.timeout;
beforeAll(() => {
  globals.fetch = fakePolar;
  // The real limits are seconds long: here they pass at once.
  AbortSignal.timeout = () => {
    const limit = new AbortController();
    setTimeout(
      () => limit.abort(new DOMException("timed out", "TimeoutError")),
      1
    );
    return limit.signal;
  };
});
afterAll(() => {
  globals.fetch = savedFetch;
  AbortSignal.timeout = savedTimeout;
});

const initial = useLicenseStore.getState();
const initialGate = useVersionGateStore.getState();
const store = () => useLicenseStore.getState();
const saved = (field: string) => fake.storeFiles.get(LICENSE_FILE)?.get(field);

/** What an earlier activation left on this device; `age` is its last check. */
const storeLicense = (age: number, expiresAt: string | null = null) =>
  fake.storeFiles.set(
    LICENSE_FILE,
    new Map<string, unknown>([
      ["license_key", KEY],
      ["activation_id", "act_1"],
      [
        "validated_data_cache",
        {
          id: "lk_1",
          key: KEY,
          displayKey: "****-123",
          status: "granted",
          customerId: "cus_1",
          expiresAt,
          usage: 1,
          limitUsage: 1,
          activationId: "act_1",
          validatedAt: Date.now() - age,
        },
      ],
    ])
  );
const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  useLicenseStore.setState(initial, true);
  useVersionGateStore.setState(initialGate, true);
  fake.reset();
  asked.length = 0;
  replies = {};
});

describe("a license server that never answers", () => {
  test("the start goes on with the cached license", async () => {
    storeLicense(DAY);
    replies = { validate: "silent" };
    await store().loadStoredLicense();
    expect(store()).toMatchObject({
      isValidated: true,
      isValidating: false,
      usingCachedValidation: true,
    });
    expect(saved("license_key")).toBe(KEY);
  });

  test("an activation stops and says so in plain words", async () => {
    replies = { activate: "silent" };
    expect(await store().validateLicense(KEY)).toBe(false);
    expect(store().isValidating).toBe(false);
    expect(store().error).toBe(
      "The license server did not answer. Check your internet connection and try again."
    );
  });
});

describe("deactivating this device", () => {
  const failures: [string, Reply][] = [
    ["no connection", "offline"],
    ["no answer", "silent"],
    ["a server error", [503, {}]],
    ["a rate limit", [429, {}]],
  ];
  for (const [name, reply] of failures) {
    test(`${name}: the license stays, so it can be tried again`, async () => {
      storeLicense(DAY);
      replies = { validate: [200, polarKey], deactivate: reply };
      await store().loadStoredLicense();

      expect(await store().clearLicense()).toBe(false);
      expect(store()).toMatchObject({ isValidated: true, licenseKey: KEY });
      expect(saved("license_key")).toBe(KEY);
      expect(saved("activation_id")).toBe("act_1");

      replies = { deactivate: [204, null] };
      expect(await store().clearLicense()).toBe(true);
      expect(asked.at(-1)?.body.activation_id).toBe("act_1");
      expect(store().isValidated).toBe(false);
      expect(saved("license_key")).toBeUndefined();
    });
  }

  test("a device Polar no longer knows is cleared here too", async () => {
    storeLicense(DAY);
    replies = { validate: [200, polarKey], deactivate: [404, {}] };
    await store().loadStoredLicense();
    expect(await store().clearLicense()).toBe(true);
    expect(saved("license_key")).toBeUndefined();
  });
});

describe("entering the key this device already holds", () => {
  // Offline for more than 30 days: the app starts as free, the key is kept.
  const startOffline = async () => {
    storeLicense(40 * DAY);
    replies = { validate: "offline" };
    await store().loadStoredLicense();
    asked.length = 0;
  };

  test("uses the stored activation, not another device slot", async () => {
    await startOffline();
    expect(store().isValidated).toBe(false);
    // The only slot is this device's own: a new activation is refused.
    replies = { validate: [200, polarKey], activate: [403, {}] };
    expect(await store().validateLicense(KEY)).toBe(true);
    expect(actions()).toEqual(["validate"]);
    expect(store().validatedData?.activationId).toBe("act_1");
    expect(saved("activation_id")).toBe("act_1");
  });

  test("activates again when that activation was removed in the portal", async () => {
    await startOffline();
    replies = { validate: [404, {}], activate: [200, activated] };
    expect(await store().validateLicense(KEY)).toBe(true);
    expect(actions()).toEqual(["validate", "activate"]);
    expect(saved("activation_id")).toBe("act_new");
  });

  test("another key is activated straight away", async () => {
    await startOffline();
    replies = { activate: [200, activated] };
    expect(await store().validateLicense("OTHER")).toBe(true);
    expect(actions()).toEqual(["activate"]);
  });
});

describe("a key whose update window has ended", () => {
  // Polar answers with the status of a key that does not exist.
  const ended: Reply = [
    404,
    { error: "ResourceNotFound", detail: "License key has expired." },
  ];
  const end = new Date(Date.now() - 10 * DAY).toISOString();
  const expiry = () => Date.parse(store().validatedData?.expiresAt ?? "");

  test("the license stays, with the end date this device knew", async () => {
    // Not checked for longer than the offline cache lasts: Polar did answer.
    storeLicense(40 * DAY, end);
    replies = { validate: ended };
    const before = Date.now();
    await store().loadStoredLicense();

    expect(store()).toMatchObject({
      isValidated: true,
      isValidating: false,
      usingCachedValidation: false,
      licenseKey: KEY,
      error: null,
    });
    expect(store().validatedData).toMatchObject({
      id: "lk_1",
      expiresAt: end,
      activationId: "act_1",
    });
    expect(saved("license_key")).toBe(KEY);
    expect(saved("activation_id")).toBe("act_1");
    // The next offline start can use it again.
    expect(store().validatedData?.validatedAt).toBeGreaterThanOrEqual(before);
    expect(saved("validated_data_cache")).toEqual(store().validatedData);
  });

  test("an end date that is still ahead here becomes now", async () => {
    storeLicense(DAY, new Date(Date.now() + 100 * DAY).toISOString());
    replies = { validate: ended };
    const before = Date.now();
    await store().loadStoredLicense();
    expect(store().isValidated).toBe(true);
    expect(expiry()).toBeGreaterThanOrEqual(before - 1);
    expect(expiry()).toBeLessThan(Date.now() + 1);
  });

  test("a stored key without saved details stays too", async () => {
    fake.storeFiles.set(
      LICENSE_FILE,
      new Map([
        ["license_key", KEY],
        ["activation_id", "act_1"],
      ])
    );
    replies = { validate: ended };
    await store().loadStoredLicense();
    expect(store()).toMatchObject({ isValidated: true, licenseKey: KEY });
    expect(expiry()).toBeLessThan(Date.now() + 1);
    expect(saved("license_key")).toBe(KEY);
  });

  test("entering it again on this device needs no new activation", async () => {
    storeLicense(DAY, end);
    replies = { validate: ended };
    expect(await store().validateLicense(KEY)).toBe(true);
    expect(actions()).toEqual(["validate"]);
    expect(saved("activation_id")).toBe("act_1");
  });
});

test("a 404 page that is not from Polar keeps the license", async () => {
  storeLicense(DAY);
  replies = { validate: "page" };
  await store().loadStoredLicense();
  expect(store().usingCachedValidation).toBe(true);
  expect(saved("license_key")).toBe(KEY);
});

describe("Remove watermark with an active license that does not cover this version", () => {
  test("shows the version notice again, then returns to the export", () => {
    let resumed = 0;
    const resume = () => {
      resumed += 1;
    };
    useLicenseStore.setState({ isValidated: true });
    useVersionGateStore.getState().setGate("2.0.0", "1.5.0");
    useVersionGateStore.getState().dismiss();

    store().openLicenseGate(resume);

    // The activation page would close at once: the license is active.
    expect(store().gateOpen).toBe(false);
    expect(useVersionGateStore.getState().dismissed).toBe(false);
    expect(resumed).toBe(0);
    store().closeLicenseGate();
    expect(resumed).toBe(1);
  });

  test("without a license the activation page opens as before", () => {
    store().openLicenseGate();
    expect(store().gateOpen).toBe(true);
  });
});
