import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The update flow: the silent Tauri updater for a license inside its update
// window, a manual GitHub download for betas and expired windows, the
// download with its progress, and the version gate. Only this file imports
// the app, updater and process plugins, so they are mocked for it alone.

type ProgressEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

interface FakeUpdate {
  version: string;
  downloadAndInstall: (onEvent: (e: ProgressEvent) => void) => Promise<void>;
}

const app = {
  version: "1.5.0",
  update: null as FakeUpdate | null,
  checks: 0,
  relaunches: 0,
};
mock.module("@tauri-apps/api/app", () => ({
  getVersion: () => Promise.resolve(app.version),
}));
mock.module("@tauri-apps/plugin-updater", () => ({
  check: () => {
    app.checks++;
    return Promise.resolve(app.update);
  },
}));
mock.module("@tauri-apps/plugin-process", () => ({
  relaunch: () => {
    app.relaunches++;
    return Promise.resolve();
  },
}));

installFakeBrowser();
const fake = await installFakeTauri();
const http = installFakeFetch();

interface Toast {
  kind: string;
  title?: string;
  description?: string;
  button?: { title: string; onClick: () => void };
}
const toasts: Toast[] = [];
const { sileo } = await import("sileo");
const original = {
  show: sileo.show,
  success: sileo.success,
  error: sileo.error,
};
const record =
  (kind: string) =>
  (options: Omit<Toast, "kind">): string => {
    toasts.push({ kind, ...options });
    return "toast-1";
  };
sileo.show = record("show") as unknown as typeof sileo.show;
sileo.success = record("success") as unknown as typeof sileo.success;
sileo.error = record("error") as unknown as typeof sileo.error;
afterAll(async () => {
  Object.assign(sileo, original);
  setSystemTime();
  // The release list this file served must not reach a later file
  const { resetReleaseCache } = await import("@/lib/github-releases");
  resetReleaseCache();
});

const { checkForUpdate, checkVersionGate, downloadAndInstall, useUpdateStore } =
  await import("@/hooks/use-app-updater");
const { useLicenseStore } = await import("@/stores/use-license-store");
const { useVersionGateStore } = await import("@/stores/use-version-gate-store");
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");

type License = NonNullable<
  ReturnType<typeof useLicenseStore.getState>["validatedData"]
>;
const license = (expiresAt: string | null): License => ({
  id: "lk_1",
  key: "KEY",
  displayKey: "****",
  status: "granted",
  customerId: "c1",
  expiresAt,
  usage: 1,
  limitUsage: null,
  activationId: "act_1",
  validatedAt: 0,
});

const release = (tag: string, published: string, prerelease = false) => ({
  tag_name: tag,
  published_at: published,
  prerelease,
  draft: false,
  html_url: `https://github.com/amajorai/backstage/releases/tag/${tag}`,
  body: `Notes for ${tag}`,
});

// github-releases keeps the list for an hour: every test runs three hours
// after the one before, so each reads the releases it serves.
let clock = Date.UTC(2026, 10, 1);
beforeEach(() => {
  clock += 3 * 3_600_000;
  setSystemTime(new Date(clock));
});

const initialUpdate = useUpdateStore.getState();
const initialGate = useVersionGateStore.getState();
const initialLicense = useLicenseStore.getState();
afterEach(() => {
  useUpdateStore.setState(initialUpdate, true);
  useVersionGateStore.setState(initialGate, true);
  useLicenseStore.setState(initialLicense, true);
  useAppSettingsStore.setState({ betaUpdatesEnabled: false });
  Object.assign(app, {
    version: "1.5.0",
    update: null,
    checks: 0,
    relaunches: 0,
  });
  toasts.length = 0;
  http.reset();
  fake.reset();
});

const serveReleases = (list: unknown[]) => {
  http.respond = () => jsonResponse(list);
};
const stableUpdate = (version: string): FakeUpdate => ({
  version,
  downloadAndInstall: () => Promise.resolve(),
});

describe("checkForUpdate inside the update window", () => {
  test("a stable update is offered for a silent install, without asking GitHub", async () => {
    app.update = stableUpdate("1.6.0");

    await checkForUpdate();

    expect(useUpdateStore.getState()).toMatchObject({
      checking: false,
      available: app.update,
      manualUpdate: null,
    });
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({
      title: "Update Available",
      description: "Version 1.6.0 is ready to install.",
      button: { title: "Install" },
    });
    expect(http.requests).toEqual([]);
  });

  test("a license without an end date also updates silently", async () => {
    useLicenseStore.setState({ validatedData: license(null) });
    await checkForUpdate();
    expect(app.checks).toBe(1);
    expect(toasts).toEqual([]);
  });

  test("with betas on, a newer pre-release is offered as a download", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    app.update = stableUpdate("1.6.0");
    serveReleases([
      release("v1.6.0", "2026-11-01T00:00:00Z"),
      release("v1.7.0-beta.1", "2026-11-20T00:00:00Z", true),
    ]);

    await checkForUpdate();

    expect(useUpdateStore.getState().manualUpdate).toMatchObject({
      version: "1.7.0-beta.1",
      prerelease: true,
      url: "https://github.com/amajorai/backstage/releases/tag/v1.7.0-beta.1",
    });
    expect(toasts.map((t) => t.title)).toEqual([
      "Update Available",
      "Beta update available",
    ]);
  });

  test("with betas on, a pre-release older than the stable update is not offered", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    app.update = stableUpdate("1.7.0");
    serveReleases([release("v1.7.0-beta.1", "2026-11-20T00:00:00Z", true)]);

    await checkForUpdate();

    expect(useUpdateStore.getState().manualUpdate).toBeNull();
    expect(toasts.map((t) => t.title)).toEqual(["Update Available"]);
  });
});

describe("checkForUpdate after the update window ended", () => {
  beforeEach(() => {
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
  });

  test("offers the newest release from before the end, never the silent updater", async () => {
    app.update = stableUpdate("1.8.0");
    serveReleases([
      release("v1.5.0", "2026-03-01T00:00:00Z"),
      release("v1.5.2", "2026-05-20T00:00:00Z"),
      release("v1.6.0", "2026-07-01T00:00:00Z"),
    ]);

    await checkForUpdate();

    expect(app.checks).toBe(0);
    expect(useUpdateStore.getState().available).toBeNull();
    expect(useUpdateStore.getState().manualUpdate).toMatchObject({
      version: "1.5.2",
      prerelease: false,
    });
    expect(toasts[0]).toMatchObject({
      title: "Update Available",
      description: "Version 1.5.2 is available to download.",
      button: { title: "View release" },
    });
  });

  test("the View release button opens the release page", async () => {
    serveReleases([release("v1.5.2", "2026-05-20T00:00:00Z")]);
    await checkForUpdate();
    toasts[0]?.button?.onClick();
    expect(fake.opened).toEqual([
      "https://github.com/amajorai/backstage/releases/tag/v1.5.2",
    ]);
  });

  test("nothing newer inside the window: no offer", async () => {
    serveReleases([release("v1.5.0", "2026-03-01T00:00:00Z")]);
    await checkForUpdate();
    expect(useUpdateStore.getState().manualUpdate).toBeNull();
    expect(toasts).toEqual([]);
  });
});

describe("checkForUpdate guards", () => {
  test("does not start while a check or a download runs", async () => {
    app.update = stableUpdate("1.6.0");
    useUpdateStore.setState({ downloading: true });
    await checkForUpdate();
    useUpdateStore.setState({ downloading: false, checking: true });
    await checkForUpdate();
    expect(app.checks).toBe(0);
  });

  test("an offline check fails quietly and stops checking", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
    http.respond = () => Promise.reject(new TypeError("offline"));

    await checkForUpdate();

    expect(useUpdateStore.getState().checking).toBe(false);
    expect(toasts).toEqual([]);
  });
});

describe("downloadAndInstall", () => {
  test("shows progress, clears the installer cache and restarts", async () => {
    fake.dirs.add("/app-cache");
    fake.dirs.add("/app-cache/updates");
    fake.files.set("/app-cache/updates/setup.exe", new Uint8Array([1]));
    const seen: number[] = [];
    const update: FakeUpdate = {
      version: "1.6.0",
      downloadAndInstall: (onEvent) => {
        onEvent({ event: "Started", data: { contentLength: 400 } });
        onEvent({ event: "Progress", data: { chunkLength: 100 } });
        seen.push(useUpdateStore.getState().progress);
        onEvent({ event: "Progress", data: { chunkLength: 300 } });
        seen.push(useUpdateStore.getState().progress);
        onEvent({ event: "Finished" });
        return Promise.resolve();
      },
    };

    await downloadAndInstall(update as never);

    expect(seen).toEqual([25, 100]);
    expect(toasts.map((t) => t.description)).toEqual([
      "0%",
      "25%",
      "100%",
      "Restarting app...",
    ]);
    expect(fake.dirs.has("/app-cache/updates")).toBe(false);
    expect(fake.files.size).toBe(0);
    expect(app.relaunches).toBe(1);
  });

  test("a download of unknown size shows 0% instead of dividing by zero", async () => {
    await downloadAndInstall({
      version: "1.6.0",
      downloadAndInstall: (onEvent: (e: ProgressEvent) => void) => {
        onEvent({ event: "Started", data: {} });
        onEvent({ event: "Progress", data: { chunkLength: 10 } });
        return Promise.resolve();
      },
    } as never);
    expect(useUpdateStore.getState().progress).toBe(0);
  });

  test("a failed download says so, does not restart and can be tried again", async () => {
    await downloadAndInstall({
      version: "1.6.0",
      downloadAndInstall: () => Promise.reject(new Error("signature mismatch")),
    } as never);

    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Update failed",
    });
    expect(useUpdateStore.getState().downloading).toBe(false);
    expect(app.relaunches).toBe(0);
  });
});

describe("checkVersionGate", () => {
  const RELEASES = [
    release("v1.4.0", "2026-03-01T00:00:00Z"),
    release("v1.5.0", "2026-08-01T00:00:00Z"),
  ];

  test("a version released after the window blocks with the newest one allowed", async () => {
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
    serveReleases(RELEASES);

    await checkVersionGate();

    expect(useVersionGateStore.getState()).toMatchObject({
      uncovered: true,
      runningVersion: "1.5.0",
      entitledVersion: "1.4.0",
    });
  });

  test("a version from inside the window is covered", async () => {
    app.version = "1.4.0";
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
    serveReleases(RELEASES);
    await checkVersionGate();
    expect(useVersionGateStore.getState().uncovered).toBe(false);
  });

  test("license data read from the offline cache never blocks", async () => {
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
      usingCachedValidation: true,
    });
    serveReleases(RELEASES);
    await checkVersionGate();
    expect(useVersionGateStore.getState().uncovered).toBe(false);
    expect(http.requests).toEqual([]);
  });

  test("a window that has not ended, or GitHub out of reach, never blocks", async () => {
    useLicenseStore.setState({
      validatedData: license("2027-06-01T00:00:00Z"),
    });
    await checkVersionGate();
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
    http.respond = () => new Response("", { status: 503 });
    await checkVersionGate();
    expect(useVersionGateStore.getState().uncovered).toBe(false);
  });
});
