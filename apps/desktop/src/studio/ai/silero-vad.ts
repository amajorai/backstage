// Silero VAD v5 (MIT, github.com/snakers4/silero-vad) on 16 kHz mono audio.
//
// The model takes 512 new samples per step plus the last 64 samples of the
// step before as context (576 in total), and a recurrent state [2, 1, 128]
// that it hands back for the next step. It answers one speech probability
// per step: one every 32 ms. The framing is kept apart from onnxruntime so
// it is tested with a fake model.

export const SILERO_SAMPLE_RATE = 16_000;
export const SILERO_FRAME_SAMPLES = 512;
export const SILERO_CONTEXT_SAMPLES = 64;
export const SILERO_STATE_SIZE = 2 * 1 * 128;
export const SILERO_FRAME_MS =
  (SILERO_FRAME_SAMPLES / SILERO_SAMPLE_RATE) * 1000;

/** URL of the bundled model, relative to the app's public folder. */
export const SILERO_MODEL_PATH = "models/silero-vad/silero_vad.onnx";

/** One model step: input of 576 samples and the state, gives probability and state. */
export type SileroStep = (
  input: Float32Array,
  state: Float32Array
) => Promise<{ probability: number; state: Float32Array }>;

/** How often progress is reported, in frames (about every 3 s of audio). */
const PROGRESS_EVERY_FRAMES = 100;

/**
 * Runs the model over the whole audio. The last partial frame is padded
 * with silence. Returns one probability per 32 ms frame.
 */
export const sileroProbabilities = async (
  samples: Float32Array,
  step: SileroStep,
  options: {
    onProgress?: (fraction: number) => void;
    cancelled?: () => boolean;
  } = {}
): Promise<Float32Array> => {
  const frames = Math.ceil(samples.length / SILERO_FRAME_SAMPLES);
  const probabilities = new Float32Array(frames);
  const input = new Float32Array(SILERO_CONTEXT_SAMPLES + SILERO_FRAME_SAMPLES);
  let state: Float32Array = new Float32Array(SILERO_STATE_SIZE);
  for (let frame = 0; frame < frames; frame++) {
    if (options.cancelled?.()) {
      throw new Error("Cancelled");
    }
    // Context: the last 64 samples of the previous input (zeros at first).
    input.copyWithin(0, SILERO_FRAME_SAMPLES);
    if (frame === 0) {
      input.fill(0, 0, SILERO_CONTEXT_SAMPLES);
    }
    const from = frame * SILERO_FRAME_SAMPLES;
    const chunk = samples.subarray(
      from,
      Math.min(samples.length, from + SILERO_FRAME_SAMPLES)
    );
    input.set(chunk, SILERO_CONTEXT_SAMPLES);
    input.fill(0, SILERO_CONTEXT_SAMPLES + chunk.length);
    const result = await step(input, state);
    probabilities[frame] = result.probability;
    state = result.state;
    if (options.onProgress && frame % PROGRESS_EVERY_FRAMES === 0) {
      options.onProgress(frame / frames);
    }
  }
  options.onProgress?.(1);
  return probabilities;
};
