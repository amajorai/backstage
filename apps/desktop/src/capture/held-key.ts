type KeyPress = Pick<KeyboardEvent, "key" | "repeat" | "timeStamp">;

/** The longest pause Windows lets a user set before a held key repeats. */
const LONGEST_PAUSE_MS = 1000;

let last = { key: "", at: Number.NEGATIVE_INFINITY };

/**
 * Whether a key is still down from its last press. `event.repeat` alone does
 * not say so here: a key that closes a capture window goes up while that
 * window is hidden, the page never hears of it, and the next press of the
 * same key counts as a repeat.
 */
export const isHeldKey = ({ key, repeat, timeStamp }: KeyPress): boolean => {
  const held =
    repeat && key === last.key && timeStamp - last.at <= LONGEST_PAUSE_MS;
  last = { key, at: timeStamp };
  return held;
};
