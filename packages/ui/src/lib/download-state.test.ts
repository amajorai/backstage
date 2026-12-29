import { describe, expect, test } from "bun:test";
import {
  downloadState,
  helpPhase,
  pressOutcome,
  READY,
} from "./download-state";

const CLICK = {
  altKey: false,
  button: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

describe("downloadState", () => {
  test("a start is ready again after a while, and the help stays", () => {
    const started = downloadState(READY, "started");
    expect(started).toEqual({ phase: "started", starts: 1 });
    const settled = downloadState(started, "settled");
    expect(settled.phase).toBe("ready");
    expect(helpPhase(settled)).toBe("started");
  });

  test("offline ends when the connection is back, not by time", () => {
    const offline = downloadState(READY, "offline");
    expect(helpPhase(offline)).toBe("offline");
    expect(downloadState(offline, "settled")).toBe(offline);
    expect(downloadState(offline, "online")).toEqual(READY);
  });

  test("a connection coming back does not cut a start short", () => {
    const started = downloadState(READY, "started");
    expect(downloadState(started, "online")).toBe(started);
  });

  test("a download that never started offers no help", () => {
    expect(helpPhase(READY)).toBe("ready");
  });
});

describe("pressOutcome", () => {
  test("a plain click starts it, unless there is no connection", () => {
    expect(pressOutcome(CLICK, true)).toBe("started");
    expect(pressOutcome(CLICK, false)).toBe("offline");
  });

  test("a middle click or a held key is left to the browser", () => {
    for (const change of [
      { button: 1 },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
    ]) {
      expect(pressOutcome({ ...CLICK, ...change }, true)).toBe("leave");
      expect(pressOutcome({ ...CLICK, ...change }, false)).toBe("leave");
    }
  });
});
