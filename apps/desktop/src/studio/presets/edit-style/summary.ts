// One answer from several videos: numbers by their weighted middle, choices
// by a vote, colours by the one closest to all the others. Each video weighs
// as much as its measurement is sure. Pure.

export interface Weighted<T> {
  value: T;
  /** Above 0. */
  weight: number;
}

export type WeightedList<T> = [Weighted<T>, ...Weighted<T>[]];

/** One field of every finding, with its weight. */
export const pickField = <T, U>(
  items: WeightedList<T>,
  read: (value: T) => U
): WeightedList<U> => {
  const [first, ...rest] = items.map(({ value, weight }) => ({
    value: read(value),
    weight,
  }));
  return [first, ...rest];
};

/** The value half of the weight is below; the mean of two when it is a tie. */
export const weightedMedian = (items: readonly Weighted<number>[]): number => {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const half = sorted.reduce((sum, item) => sum + item.weight, 0) / 2;
  let passed = 0;
  for (const [index, { value, weight }] of sorted.entries()) {
    passed += weight;
    if (passed > half) {
      return value;
    }
    if (passed === half) {
      return (value + (sorted[index + 1]?.value ?? value)) / 2;
    }
  }
  return 0;
};

/** The value with the most weight; the first one seen wins a tie. */
export const vote = <T extends string | boolean | null>(
  items: Readonly<WeightedList<T>>
): T => {
  const votes = new Map<T, number>();
  for (const { value, weight } of items) {
    votes.set(value, (votes.get(value) ?? 0) + weight);
  }
  let best = items[0].value;
  for (const [value, weight] of votes) {
    if (weight > (votes.get(best) ?? 0)) {
      best = value;
    }
  }
  return best;
};

const HEX = 16;
const CHANNELS = [1, 3, 5] as const;

const channelsOf = (color: string): number[] =>
  CHANNELS.map((at) => Number.parseInt(color.slice(at, at + 2), HEX));

/** How far two `#rrggbb` colours are apart. */
export const hexDistance = (a: string, b: string): number => {
  const other = channelsOf(b);
  return Math.hypot(
    ...channelsOf(a).map((channel, index) => channel - other[index])
  );
};

/** One of the `#rrggbb` colours, never a mix that no video shows. */
export const middleColor = (
  items: readonly Weighted<string>[],
  fallback: string
): string => {
  let best = fallback;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const { value } of items) {
    let cost = 0;
    for (const other of items) {
      cost += hexDistance(value, other.value) * other.weight;
    }
    if (cost < bestCost) {
      best = value;
      bestCost = cost;
    }
  }
  return best;
};
