import { describe, expect, test } from "bun:test";
import {
  SILERO_CONTEXT_SAMPLES,
  SILERO_FRAME_MS,
  SILERO_FRAME_SAMPLES,
  SILERO_STATE_SIZE,
  type SileroStep,
  sileroProbabilities,
} from "@/studio/ai/silero-vad";

interface Seen {
  input: Float32Array;
  state: Float32Array;
}

/**
 * A fake model: the probability is the mean of the frame's NEW samples, and
 * the state counts the steps, so the test sees what the real model would be
 * fed and that the state is carried over.
 */
const fakeModel = (seen: Seen[]): SileroStep => {
  return (input, state) => {
    seen.push({
      input: Float32Array.from(input),
      state: Float32Array.from(state),
    });
    let sum = 0;
    for (let index = SILERO_CONTEXT_SAMPLES; index < input.length; index++) {
      sum += input[index];
    }
    const next = Float32Array.from(state);
    next[0] += 1;
    return Promise.resolve({
      probability: sum / SILERO_FRAME_SAMPLES,
      state: next,
    });
  };
};

describe("Silero framing", () => {
  test("one probability per 512 samples (32 ms), the last partial frame padded", async () => {
    expect(SILERO_FRAME_MS).toBe(32);
    const samples = new Float32Array(SILERO_FRAME_SAMPLES * 2 + 100).fill(1);
    const seen: Seen[] = [];
    const probabilities = await sileroProbabilities(samples, fakeModel(seen));
    expect(probabilities).toHaveLength(3);
    expect(probabilities[0]).toBe(1);
    expect(probabilities[1]).toBe(1);
    expect(probabilities[2]).toBeCloseTo(100 / SILERO_FRAME_SAMPLES, 6);
  });

  test("each input is the previous input's last 64 samples plus 512 new ones", async () => {
    const samples = new Float32Array(SILERO_FRAME_SAMPLES * 3);
    for (let index = 0; index < samples.length; index++) {
      samples[index] = index;
    }
    const seen: Seen[] = [];
    await sileroProbabilities(samples, fakeModel(seen));
    expect(seen).toHaveLength(3);
    for (const call of seen) {
      expect(call.input).toHaveLength(
        SILERO_CONTEXT_SAMPLES + SILERO_FRAME_SAMPLES
      );
    }
    // First frame: zeros as context.
    expect([...seen[0].input.subarray(0, SILERO_CONTEXT_SAMPLES)]).toEqual(
      new Array(SILERO_CONTEXT_SAMPLES).fill(0)
    );
    expect(seen[0].input[SILERO_CONTEXT_SAMPLES]).toBe(0);
    // Second frame: context = samples 448..511, then 512..1023.
    expect(seen[1].input[0]).toBe(
      SILERO_FRAME_SAMPLES - SILERO_CONTEXT_SAMPLES
    );
    expect(seen[1].input[SILERO_CONTEXT_SAMPLES - 1]).toBe(
      SILERO_FRAME_SAMPLES - 1
    );
    expect(seen[1].input[SILERO_CONTEXT_SAMPLES]).toBe(SILERO_FRAME_SAMPLES);
    expect(seen[2].input.at(-1)).toBe(SILERO_FRAME_SAMPLES * 3 - 1);
  });

  test("the recurrent state starts at zero and is handed from step to step", async () => {
    const seen: Seen[] = [];
    await sileroProbabilities(
      new Float32Array(SILERO_FRAME_SAMPLES * 3),
      fakeModel(seen)
    );
    expect(seen[0].state).toHaveLength(SILERO_STATE_SIZE);
    expect(seen.map((call) => call.state[0])).toEqual([0, 1, 2]);
  });

  test("progress ends at 1 and a cancel stops the run", async () => {
    const reported: number[] = [];
    await sileroProbabilities(
      new Float32Array(SILERO_FRAME_SAMPLES * 250),
      fakeModel([]),
      {
        onProgress: (fraction) => reported.push(fraction),
      }
    );
    expect(reported[0]).toBe(0);
    expect(reported.at(-1)).toBe(1);
    for (const [index, value] of reported.entries()) {
      if (index > 0) {
        expect(value).toBeGreaterThanOrEqual(reported[index - 1]);
      }
    }

    let steps = 0;
    const counting: SileroStep = (input, state) => {
      steps += 1;
      return fakeModel([])(input, state);
    };
    await expect(
      sileroProbabilities(
        new Float32Array(SILERO_FRAME_SAMPLES * 10),
        counting,
        {
          cancelled: () => steps >= 4,
        }
      )
    ).rejects.toThrow("Cancelled");
    expect(steps).toBe(4);
  });

  test("no audio gives no frames", async () => {
    expect(
      await sileroProbabilities(new Float32Array(0), fakeModel([]))
    ).toHaveLength(0);
  });
});
