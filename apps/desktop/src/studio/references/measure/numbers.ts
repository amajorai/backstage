// Small sums the measuring is built from. Pure.

export const mean = (values: readonly number[]): number =>
  values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;

/** The value below which `share` (0 to 1) of the values lie; 0 for none. */
export const quantile = (values: readonly number[], share: number): number => {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
};

export const median = (values: readonly number[]): number =>
  quantile(values, 0.5);

/** Standard deviation. */
export const deviation = (values: readonly number[]): number => {
  const middle = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - middle) ** 2)));
};

/** `count` items spread evenly over the list, the first and last included. */
export const spreadOver = <T>(items: readonly T[], count: number): T[] => {
  if (items.length <= count) {
    return [...items];
  }
  if (count <= 1) {
    return count === 1 ? [items[Math.floor(items.length / 2)]] : [];
  }
  return Array.from(
    { length: count },
    (_, index) => items[Math.round((index * (items.length - 1)) / (count - 1))]
  );
};

export const roundTo = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
