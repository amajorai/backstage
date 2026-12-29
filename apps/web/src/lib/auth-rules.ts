/**
 * What the account forms ask of a field: nothing when the value is fine, or
 * the words to show under it. Plain checks, because these few do not need a
 * validation library in the browser; the account server checks again.
 */
export type AuthRule = (value: string) => string | undefined;

// The same addresses zod's z.email() takes, which the account server uses
// (auth-rules.test.ts compares the two).
const EMAIL =
  /^(?!\.)(?!.*\.\.)([a-z0-9_'+\-.]*)[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;

export const emailRule: AuthRule = (value) =>
  EMAIL.test(value) ? undefined : "Enter a valid email address";

/** A text of at least `min` characters, and of at most `max` if given. */
export const lengthRule =
  (min: number, max = Number.POSITIVE_INFINITY): AuthRule =>
  (value) => {
    if (value.length < min) {
      return `Use at least ${min} characters`;
    }
    return value.length > max ? `Use at most ${max} characters` : undefined;
  };
