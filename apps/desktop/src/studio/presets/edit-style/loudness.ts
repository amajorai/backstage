// How loud a recording is, in LUFS, the way broadcasters and ffmpeg measure
// it (ITU-R BS.1770: a filter for how the ear hears, blocks of 400 ms, quiet
// blocks left out). Takes the sound in pieces, so a long recording does not
// hold up the window. Pure.

export interface Loudness {
  /** Integrated loudness, LUFS. */
  lufs: number;
  /** The loudest sample, 0 to 1. */
  peak: number;
}

export interface LoudnessMeter {
  add: (samples: Float32Array) => void;
  /** Null when there was nothing loud enough to measure. */
  read: () => Loudness | null;
}

const STEPS_PER_SECOND = 10;
/** A block is 400 ms and starts every 100 ms. */
const STEPS_PER_BLOCK = 4;
const OFFSET = -0.691;
/** Quieter blocks are silence. */
const SILENCE_LUFS = -70;
/** Blocks this much quieter than the rest are pauses. */
const PAUSE_LU = 10;

/** The two filters of the standard, as its curves and not its 48 kHz numbers. */
const SHELF = { frequency: 1681.974_450_955_533, q: 0.707_175_236_955_419_6 };
const SHELF_GAIN_DB = 3.999_843_853_973_347;
const SHELF_SLOPE = 0.499_666_774_154_541_6;
const LOW_CUT = {
  frequency: 38.135_470_876_024_44,
  q: 0.500_327_037_323_877_3,
};

interface Filter {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const shelfAt = (sampleRate: number): Filter => {
  const k = Math.tan((Math.PI * SHELF.frequency) / sampleRate);
  const high = 10 ** (SHELF_GAIN_DB / 20);
  const band = high ** SHELF_SLOPE;
  const a0 = 1 + k / SHELF.q + k * k;
  return {
    b0: (high + (band * k) / SHELF.q + k * k) / a0,
    b1: (2 * (k * k - high)) / a0,
    b2: (high - (band * k) / SHELF.q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / SHELF.q + k * k) / a0,
  };
};

const lowCutAt = (sampleRate: number): Filter => {
  const k = Math.tan((Math.PI * LOW_CUT.frequency) / sampleRate);
  const a0 = 1 + k / LOW_CUT.q + k * k;
  return {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / LOW_CUT.q + k * k) / a0,
  };
};

/** Keeps its last two values between the pieces. */
const createFilter = ({ b0, b1, b2, a1, a2 }: Filter) => {
  let first = 0;
  let second = 0;
  return (sample: number): number => {
    const out = b0 * sample + first;
    first = b1 * sample - a1 * out + second;
    second = b2 * sample - a2 * out;
    return out;
  };
};

const toLufs = (power: number): number => OFFSET + 10 * Math.log10(power);

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mean power of every 400 ms block. */
const blocksOf = (steps: readonly number[]): number[] => {
  const blocks: number[] = [];
  for (let at = 0; at + STEPS_PER_BLOCK <= steps.length; at += 1) {
    blocks.push(meanOf(steps.slice(at, at + STEPS_PER_BLOCK)));
  }
  return blocks;
};

const integrate = (steps: readonly number[]): number | null => {
  const heard = blocksOf(steps).filter(
    (power) => power > 0 && toLufs(power) > SILENCE_LUFS
  );
  if (heard.length === 0) {
    return null;
  }
  const floor = toLufs(meanOf(heard)) - PAUSE_LU;
  return toLufs(meanOf(heard.filter((power) => toLufs(power) > floor)));
};

/** One channel in; for the same sound on two speakers add 3 LU. */
export const createLoudnessMeter = (sampleRate: number): LoudnessMeter => {
  const shelf = createFilter(shelfAt(sampleRate));
  const lowCut = createFilter(lowCutAt(sampleRate));
  const stepLength = Math.round(sampleRate / STEPS_PER_SECOND);
  const steps: number[] = [];
  let peak = 0;
  let sum = 0;
  let count = 0;
  return {
    add: (samples) => {
      for (const sample of samples) {
        peak = Math.max(peak, Math.abs(sample));
        sum += lowCut(shelf(sample)) ** 2;
        count += 1;
        if (count === stepLength) {
          steps.push(sum / stepLength);
          sum = 0;
          count = 0;
        }
      }
    },
    read: () => {
      const lufs = integrate(steps);
      return lufs === null ? null : { lufs, peak };
    },
  };
};
