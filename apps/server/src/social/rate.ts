import { isDuplicate, type Social } from "./store.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How often one account may do each thing. */
const RATES = {
  read: { max: 240, window: MINUTE },
  write: { max: 30, window: MINUTE },
  link: { max: 20, window: HOUR },
  upload: { max: 40, window: HOUR },
  part: { max: 300, window: 10 * MINUTE },
  /** Every account a post goes to counts once. */
  target: { max: 50, window: DAY },
} as const;

export type RateKind = keyof typeof RATES;

/** Counts one use. False once this account had its share of the window. */
export async function allow(
  social: Social,
  kind: RateKind,
  userId: string,
  amount = 1
): Promise<boolean> {
  const { max, window } = RATES[kind];
  const now = social.now().getTime();
  const slot = Math.floor(now / window);
  const count = () =>
    social.rates.findOneAndUpdate(
      { _id: `${kind}:${userId}:${slot}` },
      {
        $inc: { count: amount },
        $setOnInsert: { expiresAt: new Date((slot + 2) * window) },
      },
      { returnDocument: "after", upsert: true }
    );
  const rate = await count().catch((error) => {
    // Two first uses at once: one of them made the counter.
    if (isDuplicate(error)) {
      return count();
    }
    throw error;
  });
  return (rate?.count ?? 0) <= max;
}
