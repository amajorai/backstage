import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { pauseCaptureShortcuts } = await import(
  "@/components/settings/pause-capture-shortcuts"
);

const COMMAND = "studio_capture_shortcuts_pause";
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const sent = () =>
  fake.calls
    .filter((call) => call.command === COMMAND)
    .map((call) => (call.args as { paused: boolean }).paused);

afterEach(() => {
  fake.reset();
});

describe("recording a shortcut in Settings", () => {
  test("lets go of the shortcuts and takes them back after", async () => {
    fake.commands.set(COMMAND, () => null);
    const resume = pauseCaptureShortcuts();
    await settle();
    expect(sent()).toEqual([true]);
    resume();
    await settle();
    expect(sent()).toEqual([true, false]);
  });

  test("the next field waits until the one before is done", async () => {
    const waiting: (() => void)[] = [];
    fake.commands.set(
      COMMAND,
      () => new Promise<void>((resolve) => waiting.push(resolve))
    );
    const resumeFirst = pauseCaptureShortcuts();
    resumeFirst();
    const resumeSecond = pauseCaptureShortcuts();
    await settle();
    expect(sent()).toEqual([true]);
    waiting.shift()?.();
    await settle();
    expect(sent()).toEqual([true, false]);
    waiting.shift()?.();
    await settle();
    expect(sent()).toEqual([true, false, true]);
    waiting.shift()?.();
    resumeSecond();
    await settle();
    waiting.shift()?.();
    await settle();
    expect(sent()).toEqual([true, false, true, false]);
  });

  test("a failed pause does not block taking them back", async () => {
    fake.commands.set(COMMAND, () => {
      throw new Error("Desktop only");
    });
    const resume = pauseCaptureShortcuts();
    resume();
    await settle();
    expect(sent()).toEqual([true, false]);
  });
});
