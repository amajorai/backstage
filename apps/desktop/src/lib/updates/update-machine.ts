// The silent update flow as a pure state machine: no Tauri, no timers, no
// toasts. `step` takes the state and an event and returns the next state
// plus the effects to run, as data. `update-runner.ts` runs the effects and
// sends the events back, so every rule here is unit tested on its own.

/** Why an install runs: the user asked for it, or they quit with one ready. */
export type InstallReason = "restart" | "quit";

export type UpdateState =
  | { status: "idle" }
  | { status: "checking"; manual: boolean; failures: number }
  | {
      status: "downloading";
      version: string;
      progress: number;
      manual: boolean;
      failures: number;
    }
  | { status: "ready"; version: string }
  /** Ready, and the user chose later (or let the prompt go). */
  | { status: "deferred"; version: string }
  | { status: "installing"; version: string; reason: InstallReason }
  | { status: "error"; reason: string; attempt: number; retryAt: number };

export type UpdateEvent =
  | { type: "checkStarted"; manual: boolean }
  | { type: "checkFound"; version: string }
  | { type: "checkNone" }
  | { type: "checkFailed"; reason: string; now: number }
  | { type: "downloadProgress"; progress: number }
  | { type: "downloadDone" }
  | { type: "downloadFailed"; reason: string; now: number }
  /** The user pressed Restart (prompt, Settings, command palette). */
  | { type: "userRestart" }
  /** The unsaved-work check before a restart found some. */
  | { type: "unsavedFound" }
  /** Nothing is unsaved (anymore): `ok` false when a save failed. */
  | { type: "workSaved"; ok: boolean }
  | { type: "userLater" }
  /** The user closes the app. `unsaved` covers open work of any kind. */
  | { type: "quitRequested"; silent: boolean; unsaved: boolean }
  | { type: "installDone" }
  | { type: "installFailed"; reason: string }
  | { type: "retryDue" }
  | { type: "online" }
  /** The user turned automatic checks on (again). */
  | { type: "autoCheckOn" };

/** What a manual check (Settings, command palette, onboarding) answers. */
export type ManualAnswer = "upToDate" | "downloading" | "ready" | "error";

export type UpdateEffect =
  /** An automatic check: does nothing while the user has those off. */
  | { type: "check" }
  | { type: "startDownload"; version: string }
  | { type: "showPrompt"; version: string }
  | { type: "scheduleRetry"; at: number }
  | { type: "cancelRetry" }
  | { type: "checkUnsaved" }
  | { type: "askUnsaved"; version: string }
  | { type: "install"; version: string; reason: InstallReason }
  | { type: "relaunch" }
  /** Let the app close the normal way. */
  | { type: "quit" }
  | { type: "answer"; answer: ManualAnswer; reason?: string }
  | { type: "notifySaveFailed" }
  | { type: "notifyInstallFailed"; reason: string };

export interface Step {
  state: UpdateState;
  effects: UpdateEffect[];
}

export const IDLE: UpdateState = { status: "idle" };

const MINUTE = 60_000;
/** Minutes to wait after the 1st, 2nd, 3rd failure; then every hour. */
const BACKOFF_MINUTES = [1, 5, 15, 60] as const;

/** Delay before retry `attempt` (1-based). */
export const retryDelay = (attempt: number): number => {
  const index = Math.min(Math.max(attempt, 1), BACKOFF_MINUTES.length) - 1;
  return BACKOFF_MINUTES[index] * MINUTE;
};

const stay = (state: UpdateState, effects: UpdateEffect[] = []): Step => ({
  state,
  effects,
});

const failed = (
  reason: string,
  failures: number,
  now: number,
  manual: boolean
): Step => {
  const attempt = failures + 1;
  const retryAt = now + retryDelay(attempt);
  const effects: UpdateEffect[] = [{ type: "scheduleRetry", at: retryAt }];
  if (manual) {
    effects.push({ type: "answer", answer: "error", reason });
  }
  return { state: { status: "error", reason, attempt, retryAt }, effects };
};

/** A check asked for while one is not possible: say where things stand. */
const answerFor = (state: UpdateState): ManualAnswer | null => {
  switch (state.status) {
    case "downloading":
      return "downloading";
    case "ready":
    case "deferred":
    case "installing":
      return "ready";
    default:
      return null;
  }
};

const onCheckStarted = (state: UpdateState, manual: boolean): Step => {
  if (state.status === "idle") {
    return stay({ status: "checking", manual, failures: 0 });
  }
  if (state.status === "error") {
    return stay({ status: "checking", manual, failures: state.attempt }, [
      { type: "cancelRetry" },
    ]);
  }
  if (state.status === "checking") {
    return stay(manual ? { ...state, manual } : state);
  }
  if (state.status === "downloading") {
    return stay(manual ? { ...state, manual } : state, [
      ...(manual ? [{ type: "answer", answer: "downloading" } as const] : []),
    ]);
  }
  const answer = answerFor(state);
  return stay(state, manual && answer ? [{ type: "answer", answer }] : []);
};

const isReady = (
  state: UpdateState
): state is Extract<UpdateState, { status: "ready" | "deferred" }> =>
  state.status === "ready" || state.status === "deferred";

const install = (version: string, reason: InstallReason): Step => ({
  state: { status: "installing", version, reason },
  effects: [{ type: "install", version, reason }],
});

type EventOf<T extends UpdateEvent["type"]> = Extract<UpdateEvent, { type: T }>;

/** A check's result, while checking. */
const onCheckResult = (
  state: UpdateState,
  event: EventOf<"checkFound" | "checkNone" | "checkFailed">
): Step => {
  if (state.status !== "checking") {
    return stay(state);
  }
  if (event.type === "checkNone") {
    return stay(
      IDLE,
      state.manual ? [{ type: "answer", answer: "upToDate" }] : []
    );
  }
  if (event.type === "checkFailed") {
    return failed(event.reason, state.failures, event.now, state.manual);
  }
  return {
    state: {
      status: "downloading",
      version: event.version,
      progress: 0,
      manual: state.manual,
      failures: state.failures,
    },
    effects: [
      { type: "startDownload", version: event.version },
      ...(state.manual
        ? [{ type: "answer", answer: "downloading" } as const]
        : []),
    ],
  };
};

/** Progress and the end of the background download. */
const onDownload = (
  state: UpdateState,
  event: EventOf<"downloadProgress" | "downloadDone" | "downloadFailed">
): Step => {
  if (state.status !== "downloading") {
    return stay(state);
  }
  if (event.type === "downloadProgress") {
    return stay({
      ...state,
      progress: Math.min(100, Math.max(0, Math.round(event.progress))),
    });
  }
  if (event.type === "downloadFailed") {
    return failed(event.reason, state.failures, event.now, state.manual);
  }
  return {
    state: { status: "ready", version: state.version },
    effects: [{ type: "showPrompt", version: state.version }],
  };
};

/** The user's answers while an update is ready. */
const onUser = (
  state: UpdateState,
  event: EventOf<"userRestart" | "unsavedFound" | "workSaved" | "userLater">
): Step => {
  if (!isReady(state)) {
    return stay(state);
  }
  switch (event.type) {
    case "userRestart":
      return stay(state, [{ type: "checkUnsaved" }]);
    case "unsavedFound":
      return stay(state, [{ type: "askUnsaved", version: state.version }]);
    case "workSaved":
      return event.ok
        ? install(state.version, "restart")
        : stay({ status: "deferred", version: state.version }, [
            { type: "notifySaveFailed" },
          ]);
    default:
      return stay({ status: "deferred", version: state.version });
  }
};

/** How an install ended. */
const onInstallResult = (
  state: UpdateState,
  event: EventOf<"installDone" | "installFailed">
): Step => {
  if (state.status !== "installing") {
    return stay(state);
  }
  if (event.type === "installDone") {
    return stay(state, [
      state.reason === "restart" ? { type: "relaunch" } : { type: "quit" },
    ]);
  }
  // A failed install on the way out must still let the app close; the
  // next start runs the flow again.
  return stay(
    { status: "ready", version: state.version },
    state.reason === "quit"
      ? [{ type: "quit" }]
      : [{ type: "notifyInstallFailed", reason: event.reason }]
  );
};

/** The next state and the effects to run for `event` in `state`. */
export const step = (state: UpdateState, event: UpdateEvent): Step => {
  switch (event.type) {
    case "checkStarted":
      return onCheckStarted(state, event.manual);
    case "checkFound":
    case "checkNone":
    case "checkFailed":
      return onCheckResult(state, event);
    case "downloadProgress":
    case "downloadDone":
    case "downloadFailed":
      return onDownload(state, event);
    case "userRestart":
    case "unsavedFound":
    case "workSaved":
    case "userLater":
      return onUser(state, event);
    case "quitRequested":
      if (state.status === "installing") {
        // The app may be half replaced: the close waits for the install,
        // and then the app ends instead of starting again.
        return stay({ ...state, reason: "quit" });
      }
      // A prompt still on screen counts as later: the user quit instead.
      return isReady(state) && event.silent && !event.unsaved
        ? install(state.version, "quit")
        : stay(state, [{ type: "quit" }]);
    case "installDone":
    case "installFailed":
      return onInstallResult(state, event);
    case "retryDue":
    case "online":
    case "autoCheckOn": {
      if (state.status !== "error") {
        return stay(state);
      }
      return stay(
        state,
        event.type === "retryDue"
          ? [{ type: "check" }]
          : [{ type: "cancelRetry" }, { type: "check" }]
      );
    }
    default:
      return stay(state);
  }
};
