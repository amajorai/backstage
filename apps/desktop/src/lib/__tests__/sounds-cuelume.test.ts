import { beforeEach, describe, expect, mock, test } from "bun:test";

// Every sound plays a Cuelume cue; the calls are recorded instead of heard.
const played: Array<{ options?: unknown; sound: string }> = [];
const enabledCalls: boolean[] = [];

mock.module("cuelume", () => ({
  play: (sound: string, options?: unknown) => {
    played.push(options === undefined ? { sound } : { sound, options });
  },
  setEnabled: (value: boolean) => {
    enabledCalls.push(value);
  },
}));

const { createSounds } = await import("@repo/ui/sounds");

beforeEach(() => {
  played.length = 0;
  enabledCalls.length = 0;
});

describe("sounds on Cuelume", () => {
  test("each shared sound plays its Cuelume cue", () => {
    const sounds = createSounds(() => true);
    sounds.click();
    sounds.dialogOpen();
    sounds.dialogClose();
    sounds.switchOn();
    sounds.switchOff();
    sounds.download();
    sounds.success();
    sounds.error();
    expect(played).toEqual([
      { sound: "tap" },
      { sound: "open" },
      { sound: "close" },
      { sound: "toggle" },
      { sound: "toggle", options: { direction: "back" } },
      { sound: "ready", options: { emphasis: "strong" } },
      { sound: "success" },
      { sound: "error" },
    ]);
  });

  test("an app's own cue plays with its options", () => {
    const sounds = createSounds(() => true, {
      hover: { sound: "tap", options: { emphasis: "subtle", volume: 0.35 } },
    });
    sounds.hover();
    expect(played).toEqual([
      { sound: "tap", options: { emphasis: "subtle", volume: 0.35 } },
    ]);
  });

  test("the app's sound setting drives Cuelume's switch on every call", () => {
    let on = false;
    const sounds = createSounds(() => on);
    sounds.click();
    expect(played).toEqual([]);
    on = true;
    sounds.click();
    expect(played).toEqual([{ sound: "tap" }]);
    expect(enabledCalls).toEqual([false, true]);
  });
});
