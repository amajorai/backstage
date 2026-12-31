import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

// Does what the real `invoke` does, whichever file ran before this one.
type Invoke = (command: string, args?: unknown) => Promise<unknown>;
const globals = globalThis as Record<string, unknown>;
const realCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  invoke: (command: string, args: unknown = {}) =>
    (
      globals.window as { __TAURI_INTERNALS__: { invoke: Invoke } }
    ).__TAURI_INTERNALS__.invoke(command, args),
}));

const { capturePage, noteToolbarView, startCaptureErrors } = await import(
  "@/capture/capture-errors"
);
const { CaptureErrorBoundary } = await import(
  "@/capture/capture-error-boundary"
);
const { ToolbarFailed } = await import("@/capture/hud/toolbar-failed");

const earlierWindow = globals.window;
let calls: { args: unknown; command: string }[] = [];

beforeEach(() => {
  calls = [];
  globals.window = Object.assign(new EventTarget(), {
    __TAURI_INTERNALS__: {
      invoke: (command: string, args?: unknown) => {
        calls.push({ args, command });
        return Promise.resolve({ sent: true });
      },
    },
  });
});
afterEach(() => {
  globals.window = earlierWindow;
});

const sent = (report: Record<string, unknown>) => ({
  args: { report: expect.objectContaining(report) },
  command: "problem_report_send",
});

test("a window is named by the page it was opened with", () => {
  expect(capturePage("#overlay")).toBe("capture-overlay");
  expect(capturePage("#hud")).toBe("capture-toolbar");
  expect(capturePage("")).toBe("capture-toolbar");
});

test("an error and a promise nobody caught are sent with the window's name", () => {
  startCaptureErrors("capture-overlay");
  const page = globals.window as EventTarget;
  page.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error("overlay broke") })
  );
  page.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), {
      reason: new Error("overlay refused"),
    })
  );
  expect(calls).toEqual([
    sent({
      kind: "error",
      message: "Error: overlay broke",
      page: "capture-overlay",
    }),
    sent({
      kind: "rejection",
      message: "Error: overlay refused",
      page: "capture-overlay",
    }),
  ]);
});

test("the countdown has its own name", () => {
  for (const [view, page] of [
    ["countdown", "capture-countdown"],
    ["live", "capture-toolbar"],
  ] as const) {
    noteToolbarView(view);
    new CaptureErrorBoundary({ children: null }).componentDidCatch(
      new Error(`no ${view}`)
    );
    expect(calls.at(-1)).toEqual(sent({ kind: "render", page }));
  }
});

test("what cannot be drawn is reported, and the window is told", () => {
  startCaptureErrors("capture-overlay");
  const onFailed = mock(() => Promise.reject(new Error("no window")));
  const boundary = new CaptureErrorBoundary({ children: "page", onFailed });
  expect(boundary.render()).toBe("page");
  boundary.componentDidCatch(new Error("cannot draw"));
  expect(onFailed).toHaveBeenCalledTimes(1);
  expect(calls).toEqual([
    sent({ message: "Error: cannot draw", page: "capture-overlay" }),
  ]);
  boundary.state = CaptureErrorBoundary.getDerivedStateFromError();
  expect(boundary.render()).toBeUndefined();
});

test("a broken toolbar says so and can be drawn again", () => {
  const boundary = new CaptureErrorBoundary({
    children: "page",
    fallback: (retry) => <ToolbarFailed onRetry={retry} />,
  });
  boundary.state = CaptureErrorBoundary.getDerivedStateFromError();
  const shown = renderToStaticMarkup(boundary.render());
  expect(shown).toContain("The toolbar has a problem.");
  expect(shown).toContain("Try again");
  expect(shown).toContain("Hide");
});
