import { describe, expect, test } from "bun:test";
import {
  closesRecorderDialog,
  eventFromNativePhase,
  hasSession,
  opensRecorderDialog,
  showsRecordingBar,
  transition,
} from "@/studio/recorder/recorder-phase";

describe("recorder phases", () => {
  test("the happy path", () => {
    expect(transition("idle", "open")).toBe("setup");
    expect(transition("setup", "start")).toBe("countdown");
    expect(transition("countdown", "began")).toBe("recording");
    expect(transition("recording", "pause")).toBe("paused");
    expect(transition("paused", "resume")).toBe("recording");
    expect(transition("recording", "stop")).toBe("finishing");
    expect(transition("finishing", "finished")).toBe("idle");
  });

  test("illegal moves are refused", () => {
    expect(transition("idle", "start")).toBeNull();
    expect(transition("finishing", "stop")).toBeNull();
    expect(transition("recording", "close")).toBeNull();
    expect(transition("countdown", "discard")).toBeNull();
    expect(transition("idle", "fail")).toBeNull();
    expect(transition("recording", "began")).toBeNull();
  });

  test("cancel, discard and errors", () => {
    expect(transition("countdown", "cancelCountdown")).toBe("setup");
    expect(transition("paused", "discard")).toBe("idle");
    expect(transition("paused", "stop")).toBe("finishing");
    expect(transition("finishing", "fail")).toBe("error");
    expect(transition("error", "open")).toBe("setup");
    expect(transition("error", "close")).toBe("idle");
  });

  test("a take that outlived the page comes back only where none runs", () => {
    expect(transition("idle", "restore")).toBe("recording");
    expect(transition("setup", "restore")).toBe("recording");
    expect(transition("countdown", "restore")).toBeNull();
    expect(transition("recording", "restore")).toBeNull();
    expect(transition("finishing", "restore")).toBeNull();
  });

  test("session and bar visibility", () => {
    expect(hasSession("countdown")).toBe(true);
    expect(hasSession("setup")).toBe(false);
    expect(showsRecordingBar("paused")).toBe(true);
    expect(showsRecordingBar("finishing")).toBe(true);
    expect(showsRecordingBar("countdown")).toBe(false);
  });

  test("a countdown brings the record dialog up once", () => {
    // Restart on the recording bar: recording, setup, then the countdown.
    expect(opensRecorderDialog("setup", "countdown")).toBe(true);
    expect(opensRecorderDialog("countdown", "countdown")).toBe(false);
    expect(opensRecorderDialog("countdown", "recording")).toBe(false);
    expect(opensRecorderDialog("recording", "setup")).toBe(false);
    expect(opensRecorderDialog("countdown", "error")).toBe(false);
  });

  test("only a recording that begins closes the record dialog", () => {
    expect(closesRecorderDialog("countdown", "recording")).toBe(true);
    // The page was reloaded and found a take still running.
    expect(closesRecorderDialog("setup", "recording")).toBe(true);
    // Opened while a take runs, or that take goes on after a pause.
    expect(closesRecorderDialog("recording", "recording")).toBe(false);
    expect(closesRecorderDialog("paused", "recording")).toBe(false);
    expect(closesRecorderDialog("recording", "finishing")).toBe(false);
    expect(closesRecorderDialog("countdown", "setup")).toBe(false);
  });

  test("native status changes map to events", () => {
    expect(eventFromNativePhase("recording", "paused")).toBe("pause");
    expect(eventFromNativePhase("paused", "recording")).toBe("resume");
    expect(eventFromNativePhase("recording", "idle")).toBe("fail");
    expect(eventFromNativePhase("finishing", "idle")).toBeNull();
    expect(eventFromNativePhase("countdown", "starting")).toBeNull();
    expect(eventFromNativePhase("recording", "recording")).toBeNull();
  });
});
