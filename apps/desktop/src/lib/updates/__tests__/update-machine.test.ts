import { describe, expect, test } from "bun:test";
import {
  IDLE,
  retryDelay,
  step,
  type UpdateEvent,
  type UpdateState,
} from "@/lib/updates/update-machine";

const MINUTE = 60_000;
const NOW = 1_800_000_000_000;

/** Runs events from `state` and returns the last step. */
const run = (state: UpdateState, ...events: UpdateEvent[]) => {
  let current = { state, effects: [] as ReturnType<typeof step>["effects"] };
  for (const event of events) {
    current = step(current.state, event);
  }
  return current;
};

const ready: UpdateState = { status: "ready", version: "2.1.0" };
const deferred: UpdateState = { status: "deferred", version: "2.1.0" };

describe("automatic check and background download", () => {
  test("found: downloads with no answer, then one prompt when done", () => {
    const found = run(
      IDLE,
      { type: "checkStarted", manual: false },
      { type: "checkFound", version: "2.1.0" }
    );
    expect(found.state).toMatchObject({
      status: "downloading",
      version: "2.1.0",
      progress: 0,
    });
    expect(found.effects).toEqual([
      { type: "startDownload", version: "2.1.0" },
    ]);

    const halfway = step(found.state, {
      type: "downloadProgress",
      progress: 49.6,
    });
    expect(halfway.state).toMatchObject({ progress: 50 });
    expect(halfway.effects).toEqual([]);

    const done = step(halfway.state, { type: "downloadDone" });
    expect(done.state).toEqual(ready);
    expect(done.effects).toEqual([{ type: "showPrompt", version: "2.1.0" }]);
  });

  test("nothing new: back to idle without a word", () => {
    const none = run(
      IDLE,
      { type: "checkStarted", manual: false },
      { type: "checkNone" }
    );
    expect(none).toEqual({ state: IDLE, effects: [] });
  });

  test("progress stays between 0 and 100", () => {
    const downloading = run(
      IDLE,
      { type: "checkStarted", manual: false },
      { type: "checkFound", version: "2.1.0" }
    ).state;
    expect(
      step(downloading, { type: "downloadProgress", progress: 140 }).state
    ).toMatchObject({ progress: 100 });
    expect(
      step(downloading, { type: "downloadProgress", progress: -3 }).state
    ).toMatchObject({ progress: 0 });
  });
});

describe("failures and retries", () => {
  test("a failed check waits 1, 5, 15, 60 minutes, then every hour", () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual(
      [1, 5, 15, 60, 60, 60].map((m) => m * MINUTE)
    );
    let state: UpdateState = IDLE;
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      state = step(state, { type: "checkStarted", manual: false }).state;
      const failed = step(state, {
        type: "checkFailed",
        reason: "offline",
        now: NOW,
      });
      expect(failed.effects).toEqual([
        { type: "scheduleRetry", at: NOW + retryDelay(i + 1) },
      ]);
      state = failed.state;
      if (state.status === "error") {
        waits.push(state.retryAt - NOW);
        expect(state.attempt).toBe(i + 1);
      }
    }
    expect(waits).toEqual([1, 5, 15, 60, 60].map((m) => m * MINUTE));
  });

  test("download failure, then the retry checks and downloads again", () => {
    const failed = run(
      IDLE,
      { type: "checkStarted", manual: false },
      { type: "checkFound", version: "2.1.0" },
      { type: "downloadFailed", reason: "signature", now: NOW }
    );
    expect(failed.state).toEqual({
      status: "error",
      reason: "signature",
      attempt: 1,
      retryAt: NOW + MINUTE,
    });
    expect(failed.effects).toEqual([
      { type: "scheduleRetry", at: NOW + MINUTE },
    ]);

    const due = step(failed.state, { type: "retryDue" });
    expect(due.effects).toEqual([{ type: "check" }]);

    const again = run(
      due.state,
      { type: "checkStarted", manual: false },
      { type: "checkFound", version: "2.1.0" },
      { type: "downloadDone" }
    );
    expect(again.state).toEqual(ready);
  });

  test("the attempt count goes on until a check succeeds", () => {
    const second = run(
      { status: "error", reason: "x", attempt: 2, retryAt: NOW },
      { type: "checkStarted", manual: false },
      { type: "checkFailed", reason: "x", now: NOW }
    );
    expect(second.state).toMatchObject({ attempt: 3 });
    expect(second.effects).toEqual([
      { type: "scheduleRetry", at: NOW + 15 * MINUTE },
    ]);
  });

  test("offline then online: checks at once and drops the timer", () => {
    const offline = run(
      IDLE,
      { type: "checkStarted", manual: false },
      { type: "checkFailed", reason: "offline", now: NOW }
    );
    const online = step(offline.state, { type: "online" });
    expect(online.effects).toEqual([
      { type: "cancelRetry" },
      { type: "check" },
    ]);
    const started = step(online.state, { type: "checkStarted", manual: false });
    expect(started.state).toEqual({
      status: "checking",
      manual: false,
      failures: 1,
    });
    expect(started.effects).toEqual([{ type: "cancelRetry" }]);
  });

  test("automatic checks turned on again: a failed check runs at once", () => {
    const failed: UpdateState = {
      status: "error",
      reason: "offline",
      attempt: 2,
      retryAt: NOW,
    };
    expect(step(failed, { type: "autoCheckOn" })).toEqual({
      state: failed,
      effects: [{ type: "cancelRetry" }, { type: "check" }],
    });
  });

  test("online and retry do nothing unless something failed", () => {
    for (const state of [IDLE, ready, deferred]) {
      expect(step(state, { type: "online" }).effects).toEqual([]);
      expect(step(state, { type: "retryDue" }).effects).toEqual([]);
      expect(step(state, { type: "autoCheckOn" }).effects).toEqual([]);
    }
  });
});

describe("manual check answers the user", () => {
  test("up to date", () => {
    expect(
      run(IDLE, { type: "checkStarted", manual: true }, { type: "checkNone" })
        .effects
    ).toEqual([{ type: "answer", answer: "upToDate" }]);
  });

  test("found: downloading", () => {
    expect(
      run(
        IDLE,
        { type: "checkStarted", manual: true },
        { type: "checkFound", version: "2.1.0" }
      ).effects
    ).toContainEqual({ type: "answer", answer: "downloading" });
  });

  test("failed: a clear error, and the retry is still scheduled", () => {
    const failed = run(
      IDLE,
      { type: "checkStarted", manual: true },
      { type: "checkFailed", reason: "No connection", now: NOW }
    );
    expect(failed.effects).toEqual([
      { type: "scheduleRetry", at: NOW + MINUTE },
      { type: "answer", answer: "error", reason: "No connection" },
    ]);
  });

  test("while downloading or ready it says so instead of checking", () => {
    const downloading: UpdateState = {
      status: "downloading",
      version: "2.1.0",
      progress: 30,
      manual: false,
      failures: 0,
    };
    expect(step(downloading, { type: "checkStarted", manual: true })).toEqual({
      state: { ...downloading, manual: true },
      effects: [{ type: "answer", answer: "downloading" }],
    });
    for (const state of [ready, deferred]) {
      expect(step(state, { type: "checkStarted", manual: true })).toEqual({
        state,
        effects: [{ type: "answer", answer: "ready" }],
      });
      expect(
        step(state, { type: "checkStarted", manual: false }).effects
      ).toEqual([]);
    }
  });

  test("a manual download failure answers with the error", () => {
    expect(
      run(
        IDLE,
        { type: "checkStarted", manual: true },
        { type: "checkFound", version: "2.1.0" },
        { type: "downloadFailed", reason: "Bad signature", now: NOW }
      ).effects
    ).toContainEqual({
      type: "answer",
      answer: "error",
      reason: "Bad signature",
    });
  });
});

describe("restart", () => {
  test("nothing unsaved: installs and then relaunches", () => {
    const asked = step(ready, { type: "userRestart" });
    expect(asked).toEqual({
      state: ready,
      effects: [{ type: "checkUnsaved" }],
    });
    const installing = step(asked.state, { type: "workSaved", ok: true });
    expect(installing).toEqual({
      state: { status: "installing", version: "2.1.0", reason: "restart" },
      effects: [{ type: "install", version: "2.1.0", reason: "restart" }],
    });
    expect(step(installing.state, { type: "installDone" }).effects).toEqual([
      { type: "relaunch" },
    ]);
  });

  test("unsaved work: asks, saves, then installs", () => {
    const ask = run(
      deferred,
      { type: "userRestart" },
      { type: "unsavedFound" }
    );
    expect(ask.effects).toEqual([{ type: "askUnsaved", version: "2.1.0" }]);
    expect(step(ask.state, { type: "workSaved", ok: true }).effects).toEqual([
      { type: "install", version: "2.1.0", reason: "restart" },
    ]);
  });

  test("unsaved work and a save fails: no install, deferred, told", () => {
    const saved = run(
      ready,
      { type: "userRestart" },
      { type: "unsavedFound" },
      { type: "workSaved", ok: false }
    );
    expect(saved).toEqual({
      state: deferred,
      effects: [{ type: "notifySaveFailed" }],
    });
  });

  test("unsaved work and the user picks later: deferred", () => {
    expect(
      run(
        ready,
        { type: "userRestart" },
        { type: "unsavedFound" },
        {
          type: "userLater",
        }
      ).state
    ).toEqual(deferred);
  });

  test("restart means nothing before an update is ready", () => {
    expect(step(IDLE, { type: "userRestart" })).toEqual({
      state: IDLE,
      effects: [],
    });
  });

  test("install failure goes back to ready with an error toast", () => {
    const failed = run(
      ready,
      { type: "workSaved", ok: true },
      { type: "installFailed", reason: "UAC cancelled" }
    );
    expect(failed).toEqual({
      state: ready,
      effects: [{ type: "notifyInstallFailed", reason: "UAC cancelled" }],
    });
  });
});

describe("later, then quit", () => {
  test("dismissed prompt then quit: installs on the way out, then quits", () => {
    const later = step(ready, { type: "userLater" });
    expect(later).toEqual({ state: deferred, effects: [] });
    const quit = step(later.state, {
      type: "quitRequested",
      silent: true,
      unsaved: false,
    });
    expect(quit).toEqual({
      state: { status: "installing", version: "2.1.0", reason: "quit" },
      effects: [{ type: "install", version: "2.1.0", reason: "quit" }],
    });
    expect(step(quit.state, { type: "installDone" }).effects).toEqual([
      { type: "quit" },
    ]);
  });

  test("unsaved work at quit: the normal quit, no install", () => {
    expect(
      step(deferred, { type: "quitRequested", silent: true, unsaved: true })
    ).toEqual({ state: deferred, effects: [{ type: "quit" }] });
  });

  test("not a silent kind: never installs on quit", () => {
    expect(
      step(deferred, { type: "quitRequested", silent: false, unsaved: false })
    ).toEqual({ state: deferred, effects: [{ type: "quit" }] });
  });

  test("not a silent kind still restarts to update through the same prompt", () => {
    expect(step(deferred, { type: "workSaved", ok: true }).effects).toEqual([
      { type: "install", version: "2.1.0", reason: "restart" },
    ]);
  });

  test("quit with nothing ready just quits", () => {
    for (const state of [
      IDLE,
      { status: "checking", manual: false, failures: 0 } as const,
      {
        status: "downloading",
        version: "2.1.0",
        progress: 10,
        manual: false,
        failures: 0,
      } as const,
      { status: "error", reason: "x", attempt: 1, retryAt: NOW } as const,
    ]) {
      expect(
        step(state, { type: "quitRequested", silent: true, unsaved: false })
          .effects
      ).toEqual([{ type: "quit" }]);
    }
  });

  test("an install on quit that fails still quits, without a toast", () => {
    const failed = run(
      deferred,
      { type: "quitRequested", silent: true, unsaved: false },
      { type: "installFailed", reason: "disk full" }
    );
    expect(failed).toEqual({ state: ready, effects: [{ type: "quit" }] });
  });
});

describe("closing the window while a restart installs", () => {
  const closing = run(
    ready,
    { type: "workSaved", ok: true },
    { type: "quitRequested", silent: true, unsaved: false }
  );

  test("the close waits: no quit while files are replaced", () => {
    expect(closing).toEqual({
      state: { status: "installing", version: "2.1.0", reason: "quit" },
      effects: [],
    });
  });

  test("installed: the app ends and does not start again", () => {
    expect(step(closing.state, { type: "installDone" }).effects).toEqual([
      { type: "quit" },
    ]);
  });

  test("the install fails: the app still ends", () => {
    expect(
      step(closing.state, { type: "installFailed", reason: "disk full" })
    ).toEqual({ state: ready, effects: [{ type: "quit" }] });
  });
});

describe("events out of place change nothing", () => {
  test("late download events after an install started are ignored", () => {
    const installing: UpdateState = {
      status: "installing",
      version: "2.1.0",
      reason: "restart",
    };
    for (const event of [
      { type: "downloadDone" },
      { type: "downloadProgress", progress: 3 },
      { type: "checkFound", version: "2.2.0" },
      { type: "checkNone" },
      { type: "userLater" },
      { type: "userRestart" },
    ] as UpdateEvent[]) {
      expect(step(installing, event)).toEqual({
        state: installing,
        effects: [],
      });
    }
  });
});
