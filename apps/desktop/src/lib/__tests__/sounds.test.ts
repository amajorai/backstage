import { describe, expect, test } from "bun:test";
import { createSounds, guardSound } from "@repo/ui/sounds";

const SHARED_NAMES = [
  "click",
  "success",
  "error",
  "dialogOpen",
  "dialogClose",
  "switchOn",
  "switchOff",
  "download",
];

describe("guardSound", () => {
  test("plays only while the switch is on, read on every call", () => {
    let enabled = false;
    let plays = 0;
    const play = guardSound(
      () => enabled,
      () => {
        plays += 1;
      }
    );
    play();
    expect(plays).toBe(0);
    enabled = true;
    play();
    play();
    expect(plays).toBe(2);
    enabled = false;
    play();
    expect(plays).toBe(2);
  });
});

describe("createSounds", () => {
  test("builds the shared sounds when no extras are given", () => {
    const sounds = createSounds(() => false);
    expect(Object.keys(sounds).sort()).toEqual([...SHARED_NAMES].sort());
  });

  test("adds the app's own sounds next to the shared ones", () => {
    const sounds = createSounds(() => false, {
      hover: {
        source: { type: "sine", frequency: 1200 },
        envelope: { decay: 0.02 },
        gain: 0.06,
      },
    });
    expect(Object.keys(sounds).sort()).toEqual(
      [...SHARED_NAMES, "hover"].sort()
    );
  });

  test("a muted sound does nothing when called", () => {
    const sounds = createSounds(() => false);
    for (const play of Object.values(sounds)) {
      expect(play()).toBeUndefined();
    }
  });
});
