import { beforeEach, describe, expect, test } from "bun:test";
import {
  app,
  fake,
  http,
  installUpdaterTest,
  license,
  phase,
  release,
  serveReleases,
  settle,
  stableUpdate,
  toasts,
  updater,
  useAppSettingsStore,
  useLicenseStore,
  useUpdateStore,
  useVersionGateStore,
} from "@/hooks/__tests__/updater-test-setup";
import { jsonResponse } from "@/test-support/fake-fetch";

// Checks inside and after the license's update window, betas, and the
// version gate. The background download, restart and quit flow is in
// update-flow.test.ts.

await installUpdaterTest();

const {
  checkForUpdate,
  checkRenewal,
  checkVersionGate,
  followLicense,
  updateWindowOf,
} = updater;

describe("checkForUpdate inside the update window", () => {
  test("a stable update downloads quietly, then one Update ready prompt", async () => {
    app.update = stableUpdate("1.6.0", { chunks: [100, 300] });

    await checkForUpdate();
    await settle();

    expect(phase()).toEqual({ status: "ready", version: "1.6.0" });
    expect(useUpdateStore.getState().available).toBe(app.update as never);
    expect(useUpdateStore.getState().manualUpdate).toBeNull();
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({
      title: "Update ready",
      description: "Backstage 1.6.0 is ready. Restart to update.",
      action: { label: "Restart" },
    });
    expect(http.requests).toEqual([]);
  });

  test("the download progress goes to the store, with no toast", async () => {
    const seen: number[] = [];
    const unsubscribe = useUpdateStore.subscribe((state) => {
      if (state.phase.status === "downloading") {
        seen.push(state.phase.progress);
      }
    });
    app.update = stableUpdate("1.6.0", { chunks: [100, 300] });
    await checkForUpdate();
    await settle();
    unsubscribe();
    expect(seen).toEqual([0, 25, 100]);
  });

  test("a license without an end date also updates", async () => {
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
    await settle();

    expect(useUpdateStore.getState().manualUpdate).toMatchObject({
      version: "1.7.0-beta.1",
      prerelease: true,
      url: "https://github.com/amajorai/backstage/releases/tag/v1.7.0-beta.1",
    });
    expect(toasts.map((t) => t.title)).toEqual([
      "Beta update available",
      "Update ready",
    ]);
  });

  test("with betas on, a pre-release older than the stable update is not offered", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    app.update = stableUpdate("1.7.0");
    serveReleases([release("v1.7.0-beta.1", "2026-11-20T00:00:00Z", true)]);

    await checkForUpdate();
    await settle();

    expect(useUpdateStore.getState().manualUpdate).toBeNull();
    expect(toasts.map((t) => t.title)).toEqual(["Update ready"]);
  });

  test("with betas on and GitHub out of reach, the stable update still comes", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    app.update = stableUpdate("1.6.0");
    http.respond = () => Promise.reject(new TypeError("offline"));
    await checkForUpdate();
    await settle();
    expect(phase()).toEqual({ status: "ready", version: "1.6.0" });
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
    expect(phase()).toEqual({ status: "idle" });
    expect(useUpdateStore.getState().manualUpdate).toMatchObject({
      version: "1.5.2",
      prerelease: false,
    });
    expect(toasts[0]).toMatchObject({
      title: "Update Available",
      description: "Version 1.5.2 is available to download.",
      action: { label: "View release" },
    });
  });

  test("the View release button opens the release page", async () => {
    serveReleases([release("v1.5.2", "2026-05-20T00:00:00Z")]);
    await checkForUpdate();
    toasts[0]?.action?.onClick();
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

  test("a manual check with an offer does not also say up to date", async () => {
    serveReleases([release("v1.5.2", "2026-05-20T00:00:00Z")]);
    await checkForUpdate({ manual: true });
    await settle();
    expect(toasts.map((t) => t.title)).toEqual(["Update Available"]);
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

  const uncovered = () => useVersionGateStore.getState().uncovered;
  const ENDED = "2026-06-01T00:00:00Z";
  const RENEWED = "2027-06-01T00:00:00Z";

  test("a renewed license turns the gate off again", async () => {
    useLicenseStore.setState({ validatedData: license(ENDED) });
    serveReleases(RELEASES);
    await checkVersionGate();
    expect(uncovered()).toBe(true);

    useLicenseStore.setState({ validatedData: license(RENEWED) });
    await checkVersionGate();
    expect(uncovered()).toBe(false);
  });

  test("the gate goes with the license it was about", () => {
    const renewed = license(RENEWED);
    useVersionGateStore.getState().setGate("1.5.0", "1.4.0");
    useLicenseStore.setState({ validatedData: renewed });
    followLicense(updateWindowOf(renewed));
    expect(uncovered()).toBe(false);

    // The same license is not checked twice
    useVersionGateStore.getState().setGate("1.5.0", "1.4.0");
    followLicense(updateWindowOf(renewed));
    expect(uncovered()).toBe(true);

    // Deactivated
    useLicenseStore.setState({ validatedData: null });
    followLicense(updateWindowOf(null));
    expect(uncovered()).toBe(false);
  });

  test("a check that ends after the license was replaced changes nothing", async () => {
    useLicenseStore.setState({ validatedData: license(ENDED) });
    http.respond = () => {
      useLicenseStore.setState({ validatedData: license(RENEWED) });
      return jsonResponse(RELEASES);
    };
    await checkVersionGate();
    expect(uncovered()).toBe(false);
  });

  describe("I've already renewed", () => {
    const polar = { status: 200, key: "granted", expires: ENDED };
    beforeEach(() => {
      Object.assign(polar, { status: 200, key: "granted", expires: ENDED });
      fake.storeFiles.set(
        "license.json",
        new Map([
          ["license_key", "KEY"],
          ["activation_id", "act_1"],
        ])
      );
      useVersionGateStore.getState().setGate("1.5.0", "1.4.0");
      http.respond = ({ url }) =>
        url.host === "api.github.com"
          ? jsonResponse(RELEASES)
          : jsonResponse(
              polar.status === 404
                ? { detail: "License key has expired." }
                : { id: "lk_1", status: polar.key, expires_at: polar.expires },
              polar.status
            );
    });

    test("a renewal that landed covers this version", async () => {
      polar.expires = RENEWED;
      expect(await checkRenewal()).toBe("covered");
      expect(uncovered()).toBe(false);
    });

    test("no renewal yet keeps the notice", async () => {
      expect(await checkRenewal()).toBe("uncovered");
      expect(uncovered()).toBe(true);
    });

    test("a window that Polar reports as ended keeps the notice and the license", async () => {
      fake.storeFiles
        .get("license.json")
        ?.set("validated_data_cache", license(ENDED));
      polar.status = 404;
      expect(await checkRenewal()).toBe("uncovered");
      expect(uncovered()).toBe(true);
      expect(useLicenseStore.getState().licenseKey).toBe("KEY");
    });

    test("a revoked license is not reported as renewed", async () => {
      polar.key = "revoked";
      expect(await checkRenewal()).toBe("inactive");
      expect(useLicenseStore.getState().error).toBe("License is revoked");
    });
  });
});
