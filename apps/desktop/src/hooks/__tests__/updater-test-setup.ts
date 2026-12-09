import { afterAll, afterEach, beforeEach, mock, setSystemTime } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import {
  type FakeFetch,
  installFakeFetch,
  jsonResponse,
} from "@/test-support/fake-fetch";
import { installFakeTauri } from "@/test-support/fake-tauri";
import type { FakeTauri } from "@/test-support/fake-tauri-state";

// Shared setup of the updater tests (app-updater.test.ts, update-flow.test.ts):
// the app, updater and process plugins, unsaved work and the toasts, faked
// for the calling file alone. Each test file awaits `installUpdaterTest()`
// at its top level before it touches anything else here. The rules of the
// machine itself are in update-machine.test.ts.

export type ProgressEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export interface FakeUpdate {
  version: string;
  date?: string;
  body?: string;
  download: (onEvent: (e: ProgressEvent) => void) => Promise<void>;
  install: () => Promise<void>;
}

export const app = {
  version: "1.5.0",
  update: null as FakeUpdate | null,
  checkError: null as Error | null,
  checks: 0,
  relaunches: 0,
  installs: 0,
  unsaved: false,
  saveOk: true,
};
interface Toast {
  kind: string;
  title?: string;
  description?: string;
  button?: { title: string; onClick: () => void };
}
export const toasts: Toast[] = [];

export let fake: FakeTauri;
export let http: FakeFetch;
export let updater: typeof import("@/hooks/use-app-updater");
export let runner: typeof import("@/lib/updates/update-runner");
export let useLicenseStore: typeof import("@/stores/use-license-store").useLicenseStore;
export let useVersionGateStore: typeof import("@/stores/use-version-gate-store").useVersionGateStore;
export let useAppSettingsStore: typeof import("@/stores/use-app-settings-store").useAppSettingsStore;
export let useUpdateStore: typeof import("@/lib/updates/update-store").useUpdateStore;

// github-releases keeps the list for an hour: every test runs three hours
// after the one before, so each reads the releases it serves.
let clock = Date.UTC(2026, 10, 1);

/** Fakes the plugins for the calling test file and imports the app code. */
export const installUpdaterTest = async (): Promise<void> => {
  mock.module("@tauri-apps/api/app", () => ({
    getVersion: () => Promise.resolve(app.version),
  }));
  mock.module("@tauri-apps/plugin-updater", () => ({
    check: () => {
      app.checks++;
      return app.checkError
        ? Promise.reject(app.checkError)
        : Promise.resolve(app.update);
    },
  }));
  mock.module("@tauri-apps/plugin-process", () => ({
    relaunch: () => {
      app.relaunches++;
      return Promise.resolve();
    },
  }));
  // Unsaved work is the tab strip's own check (tested with the tabs store);
  // here it is a switch, so the flow around it can be followed.
  mock.module("@/lib/updates/unsaved-work", () => ({
    hasUnsavedWork: () => app.unsaved,
    recordingInProgress: () => false,
    busyWith: () => null,
    saveAllUnsaved: () => {
      if (app.saveOk) {
        app.unsaved = false;
      }
      return Promise.resolve(app.saveOk);
    },
    registerProjectSaver: () => () => undefined,
    dirtyProjectTabs: () => [],
  }));

  installFakeBrowser();
  fake = await installFakeTauri();
  http = installFakeFetch();

  const { sileo } = await import("sileo");
  const original = {
    show: sileo.show,
    success: sileo.success,
    error: sileo.error,
    info: sileo.info,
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
  sileo.info = record("info") as unknown as typeof sileo.info;
  afterAll(async () => {
    Object.assign(sileo, original);
    setSystemTime();
    // The release list this file served must not reach a later file
    const { resetReleaseCache } = await import("@/lib/github-releases");
    resetReleaseCache();
  });

  updater = await import("@/hooks/use-app-updater");
  runner = await import("@/lib/updates/update-runner");
  ({ useLicenseStore } = await import("@/stores/use-license-store"));
  ({ useVersionGateStore } = await import("@/stores/use-version-gate-store"));
  ({ useAppSettingsStore } = await import("@/stores/use-app-settings-store"));
  ({ useUpdateStore } = await import("@/lib/updates/update-store"));

  beforeEach(() => {
    clock += 3 * 3_600_000;
    setSystemTime(new Date(clock));
    fake.commands.set("update_install_info", () => ({
      kind: "nsisCurrentUser",
      silent: true,
    }));
    fake.commands.set("mark_update_quit", () => null);
  });

  const initialUpdate = useUpdateStore.getState();
  const initialGate = useVersionGateStore.getState();
  const initialLicense = useLicenseStore.getState();
  afterEach(() => {
    runner.resetUpdateRunner();
    useUpdateStore.setState(initialUpdate, true);
    useVersionGateStore.setState(initialGate, true);
    useLicenseStore.setState(initialLicense, true);
    useAppSettingsStore.setState({ betaUpdatesEnabled: false });
    Object.assign(app, {
      version: "1.5.0",
      update: null,
      checkError: null,
      checks: 0,
      relaunches: 0,
      installs: 0,
      unsaved: false,
      saveOk: true,
    });
    toasts.length = 0;
    http.reset();
    fake.reset();
  });
};

type License = NonNullable<
  ReturnType<typeof useLicenseStore.getState>["validatedData"]
>;
export const license = (expiresAt: string | null): License => ({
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

export const release = (
  tag: string,
  published: string,
  prerelease = false
) => ({
  tag_name: tag,
  published_at: published,
  prerelease,
  draft: false,
  html_url: `https://github.com/amajorai/backstage/releases/tag/${tag}`,
  body: `Notes for ${tag}`,
});

export const serveReleases = (list: unknown[]) => {
  http.respond = () => jsonResponse(list);
};

/** An update whose download reports `chunks` and then passes or fails. */
export const stableUpdate = (
  version: string,
  options: { chunks?: number[]; fail?: string } = {}
): FakeUpdate => ({
  version,
  download: (onEvent) => {
    const chunks = options.chunks ?? [];
    onEvent({
      event: "Started",
      data: { contentLength: chunks.reduce((a, b) => a + b, 0) },
    });
    for (const chunkLength of chunks) {
      onEvent({ event: "Progress", data: { chunkLength } });
    }
    if (options.fail) {
      return Promise.reject(new Error(options.fail));
    }
    onEvent({ event: "Finished" });
    return Promise.resolve();
  },
  install: () => {
    app.installs++;
    return Promise.resolve();
  },
});

/** Lets the fire-and-forget download, install and toasts run. */
export const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 1));
};

export const phase = () => useUpdateStore.getState().phase;

/** Waits until `done` holds (the install first writes settings and tabs). */
export const until = async (done: () => boolean) => {
  const deadline = Date.now() + 3000;
  while (!done() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  if (!done()) {
    throw new Error("timed out waiting for the update flow");
  }
};
