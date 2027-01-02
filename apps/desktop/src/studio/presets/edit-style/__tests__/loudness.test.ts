import { describe, expect, test } from "bun:test";
import {
  createLoudnessMeter,
  type Loudness,
} from "@/studio/presets/edit-style/loudness";

const SAMPLE_RATE = 16_000;

const tone = (seconds: number, height: number): Float32Array =>
  Float32Array.from(
    { length: seconds * SAMPLE_RATE },
    (_, at) => height * Math.sin((2 * Math.PI * 997 * at) / SAMPLE_RATE)
  );

const measure = (...pieces: Float32Array[]): Loudness => {
  const meter = createLoudnessMeter(SAMPLE_RATE);
  for (const piece of pieces) {
    meter.add(piece);
  }
  const loudness = meter.read();
  if (!loudness) {
    throw new Error("nothing was heard");
  }
  return loudness;
};

describe("loudness", () => {
  test("reads the tone of the standard as the standard says", () => {
    // A full tone on one speaker is -3.01 LUFS, a tenth of it 20 less.
    const { lufs, peak } = measure(tone(5, 0.1));
    expect(Math.abs(lufs + 23.01)).toBeLessThan(0.5);
    expect(peak).toBeCloseTo(0.1, 2);
  });

  test("half as high is 6 LU quieter", () => {
    const step = measure(tone(5, 0.4)).lufs - measure(tone(5, 0.2)).lufs;
    expect(step).toBeCloseTo(6.02, 1);
  });

  test("pauses do not make a voice quieter", () => {
    const voice = measure(tone(10, 0.2)).lufs;
    const withPause = measure(
      tone(10, 0.2),
      new Float32Array(10 * SAMPLE_RATE)
    ).lufs;
    expect(Math.abs(voice - withPause)).toBeLessThan(0.5);
  });

  test("is the same in pieces of any length", () => {
    const sound = tone(3, 0.3);
    const whole = measure(sound);
    const cut = measure(sound.subarray(0, 777), sound.subarray(777));
    expect(cut.lufs).toBeCloseTo(whole.lufs, 6);
  });

  test("silence has no loudness", () => {
    const meter = createLoudnessMeter(SAMPLE_RATE);
    expect(meter.read()).toBeNull();
    meter.add(new Float32Array(SAMPLE_RATE * 2));
    expect(meter.read()).toBeNull();
  });
});
