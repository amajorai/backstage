import { describe, expect, test } from "bun:test";
import { LENGTH_MS } from "@/studio/presets/edit-style/__tests__/samples";
import {
  applySoundRule,
  type VoiceLoudness,
  voiceStateOf,
} from "@/studio/presets/edit-style/sound-rule";
import { createDefaultEdit } from "@/studio/types";

const edit = createDefaultEdit(LENGTH_MS);
const RULE = { loudness: -14 };

const voice = (more: Partial<VoiceLoudness> = {}): VoiceLoudness => ({
  lufs: -18,
  peak: 0.3,
  volume: "microphoneGain",
  ...more,
});

describe("the voice of a style", () => {
  test("is turned up to the loudness, the other sound stays", () => {
    const after = applySoundRule(edit, RULE, voice());
    expect(after.audio.microphoneGain).toBeCloseTo(1.58, 2);
    expect(after.audio.systemGain).toBe(edit.audio.systemGain);
    const state = voiceStateOf(after, RULE, voice());
    expect(state.loudness).toBeCloseTo(-14, 1);
    expect(state.matches).toBe(true);
  });

  test("is turned down when it is too loud", () => {
    const after = applySoundRule(edit, RULE, voice({ lufs: -8, peak: 1 }));
    expect(after.audio.microphoneGain).toBeCloseTo(0.5, 2);
  });

  test("stops where its loudest moment would crackle", () => {
    const loud = voice({ peak: 0.7 });
    const after = applySoundRule(edit, RULE, loud);
    expect(after.audio.microphoneGain).toBeCloseTo(1.2, 2);
    expect(voiceStateOf(after, RULE, loud)).toMatchObject({
      matches: false,
      atLimit: true,
    });
  });

  test("gives the same again", () => {
    const once = applySoundRule(edit, RULE, voice());
    expect(applySoundRule(once, RULE, voice())).toEqual(once);
  });

  test("says nothing of a video that has no voice or is muted", () => {
    expect(applySoundRule(edit, RULE, null)).toBe(edit);
    expect(voiceStateOf(edit, RULE, null).loudness).toBeNull();
    const muted = { ...edit, audio: { ...edit.audio, muted: true } };
    expect(voiceStateOf(muted, RULE, voice()).loudness).toBeNull();
  });
});
