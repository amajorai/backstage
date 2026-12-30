import { describe, expect, test } from "bun:test";
import {
  app,
  type FakeUpdate,
  fake,
  http,
  installUpdaterTest,
  license,
  phase,
  runner,
  settle,
  showWindow,
  stableUpdate,
  toasts,
  until,
  updater,
  useAppSettingsStore,
  useLicenseStore,
  useUpdateStore,
} from "@/hooks/__tests__/updater-test-setup";

// The silent update flow around a found update: failures and retries,
// manual answers, restart with or without unsaved work, install on quit.

await installUpdaterTest();

const { checkForUpdate } = updater;
const { answerUnsaved, requestQuit, restartToUpdate } = runner;

/** What Rust was told about a running install, in order. */
const installStates = () =>
  fake.calls
    .filter((call) => call.command === "set_update_installing")
    .map((call) => call.args.installing);

describe("checkForUpdate guards and failures", () => {
  test("does not check again while downloading or ready", async () => {
    useUpdateStore.setState({
      phase: {
        status: "downloading",
        version: "1.6.0",
        progress: 10,
        manual: false,
        failures: 0,
      },
    });
    await checkForUpdate();
    useUpdateStore.setState({ phase: { status: "ready", version: "1.6.0" } });
    await checkForUpdate();
    expect(app.checks).toBe(0);
    expect(toasts).toEqual([]);
  });

  test("an automatic check that fails says nothing and waits to retry", async () => {
    app.checkError = new Error("offline");
    await checkForUpdate();
    expect(phase()).toMatchObject({ status: "error", attempt: 1 });
    expect(toasts).toEqual([]);
  });

  test("an offline check after the window ended fails quietly too", async () => {
    useAppSettingsStore.setState({ betaUpdatesEnabled: true });
    useLicenseStore.setState({
      validatedData: license("2026-06-01T00:00:00Z"),
    });
    http.respond = () => Promise.reject(new TypeError("offline"));
    await checkForUpdate();
    expect(phase().status).toBe("error");
    expect(toasts).toEqual([]);
  });

  test("a failed download says nothing and does not install", async () => {
    app.update = stableUpdate("1.6.0", { fail: "signature mismatch" });
    await checkForUpdate();
    await settle();
    expect(phase()).toMatchObject({
      status: "error",
      reason: "signature mismatch",
    });
    expect(toasts).toEqual([]);
    expect(app.installs).toBe(0);
  });

  test("a manual check answers: up to date", async () => {
    await checkForUpdate({ manual: true });
    await settle();
    expect(toasts).toMatchObject([
      {
        kind: "success",
        title: "You're up to date",
        description: "Version 1.5.0 is the latest.",
      },
    ]);
  });

  test("a manual check answers: a clear error with Retry", async () => {
    app.checkError = new Error("offline");
    await checkForUpdate({ manual: true });
    expect(toasts).toMatchObject([
      {
        kind: "error",
        title: "Could not check for updates",
        action: { label: "Retry" },
      },
    ]);
    app.checkError = null;
    toasts[0]?.action?.onClick();
    await settle();
    expect(app.checks).toBe(2);
    expect(toasts.at(-1)?.title).toBe("You're up to date");
  });

  test("a manual check while ready says it is ready", async () => {
    useUpdateStore.setState({
      phase: { status: "deferred", version: "1.6.0" },
    });
    await checkForUpdate({ manual: true });
    expect(toasts).toMatchObject([{ title: "Update ready" }]);
  });
});

describe("an update that is ready while Backstage is in the tray", () => {
  test("the prompt waits until the window is back", async () => {
    app.windowVisible = false;
    app.update = stableUpdate("1.6.0");
    await checkForUpdate();
    await settle();
    expect(phase()).toEqual({ status: "ready", version: "1.6.0" });
    expect(toasts).toEqual([]);

    showWindow();
    await settle();
    expect(toasts).toMatchObject([
      { title: "Update ready", action: { label: "Restart" } },
    ]);

    // Once: the next look at the window says nothing more.
    showWindow();
    await settle();
    expect(toasts).toHaveLength(1);
  });

  test("no prompt when it was answered before the window came back", async () => {
    app.windowVisible = false;
    app.update = stableUpdate("1.6.0");
    await checkForUpdate();
    await settle();
    useUpdateStore.setState({
      phase: { status: "deferred", version: "1.6.0" },
    });
    showWindow();
    await settle();
    expect(toasts).toEqual([]);
  });
});

describe("restart to update", () => {
  const readyUpdate = async () => {
    app.update = stableUpdate("1.6.0");
    await checkForUpdate();
    await settle();
    toasts.length = 0;
  };

  test("nothing unsaved: writes settings, installs, relaunches", async () => {
    await readyUpdate();
    restartToUpdate();
    await until(() => app.relaunches === 1);
    expect(app.installs).toBe(1);
    expect(fake.calls.map((c) => c.command)).not.toContain("mark_update_quit");
  });

  test("the prompt's Restart button does the same", async () => {
    app.update = stableUpdate("1.6.0");
    await checkForUpdate();
    await settle();
    toasts[0]?.action?.onClick();
    await until(() => app.installs === 1);
  });

  test("unsaved work: asks first, then saves and restarts", async () => {
    await readyUpdate();
    app.unsaved = true;
    restartToUpdate();
    await settle();
    expect(useUpdateStore.getState().unsavedPrompt).toBe("1.6.0");
    expect(app.installs).toBe(0);
    answerUnsaved(true);
    expect(useUpdateStore.getState().unsavedPrompt).toBeNull();
    await until(() => app.installs === 1);
  });

  test("unsaved work and a failed save: no restart, told so", async () => {
    await readyUpdate();
    app.unsaved = true;
    restartToUpdate();
    answerUnsaved(false);
    await settle();
    expect(app.installs).toBe(0);
    expect(phase()).toEqual({ status: "deferred", version: "1.6.0" });
    expect(toasts).toMatchObject([{ kind: "error", title: "Not restarted" }]);
  });

  test("closing the window waits for the install and then ends", async () => {
    await readyUpdate();
    let finish = (): void => undefined;
    (app.update as FakeUpdate).install = () =>
      new Promise<void>((resolve) => {
        app.installs++;
        finish = resolve;
      });
    restartToUpdate();
    await until(() => app.installs === 1);

    let closed = false;
    const close = requestQuit().then(() => {
      closed = true;
    });
    await settle();
    expect(closed).toBe(false);
    // Rust knows of the install, so it does not end the held close either.
    expect(installStates()).toEqual([true]);

    finish();
    await close;
    expect(installStates()).toEqual([true, false]);
    expect(app.relaunches).toBe(0);
  });

  test("an install that fails goes back to ready with an error", async () => {
    await readyUpdate();
    (app.update as FakeUpdate).install = () =>
      Promise.reject(new Error("cancelled"));
    restartToUpdate();
    await until(() => phase().status === "ready");
    expect(installStates()).toEqual([true, false]);
    expect(toasts).toMatchObject([{ kind: "error", title: "Update failed" }]);
    expect(app.relaunches).toBe(0);
  });
});

describe("install on quit", () => {
  const deferUpdate = async () => {
    app.update = stableUpdate("1.6.0");
    await checkForUpdate();
    await settle();
    useUpdateStore.setState({
      phase: { status: "deferred", version: "1.6.0" },
    });
    toasts.length = 0;
  };

  test("silent install: marks the quit, installs, then lets the app close", async () => {
    await deferUpdate();
    await requestQuit();
    expect(fake.calls).toContainEqual({
      command: "mark_update_quit",
      args: { version: "1.6.0" },
    });
    expect(app.installs).toBe(1);
    expect(app.relaunches).toBe(0);
  });

  test("unsaved work at quit: the app closes without installing", async () => {
    await deferUpdate();
    app.unsaved = true;
    await requestQuit();
    expect(app.installs).toBe(0);
  });

  test("an install that needs a prompt never runs on quit", async () => {
    await deferUpdate();
    useUpdateStore.setState({
      installInfo: { kind: "other", silent: false },
    });
    await requestQuit();
    expect(app.installs).toBe(0);
  });

  test("a failing quit marker still lets the app close, without installing", async () => {
    await deferUpdate();
    fake.commands.set("mark_update_quit", () => {
      throw new Error("disk full");
    });
    await requestQuit();
    expect(app.installs).toBe(0);
    expect(toasts).toEqual([]);
  });

  test("nothing ready: the quit is not held up", async () => {
    await requestQuit();
    expect(app.installs).toBe(0);
  });
});
