import { TogetherProblem } from "./problem.js";
import { type Together, upsert } from "./store.js";

const MINUTE = 60_000;

/** How often each thing may happen for one of its keys. */
const RATES = {
  /** One pass. */
  guest: { max: 120, window: MINUTE },
  /** One account. */
  list: { max: 60, window: MINUTE },
  /** One account. */
  release: { max: 30, window: 10 * MINUTE },
  /** One license key on one computer. */
  seat: { max: 30, window: 10 * MINUTE },
  /**
   * Everybody together who never had a seat before. Each try asks Polar, and
   * made-up keys get round a limit for each key. Teams that had a seat do not
   * count here, so a flood of keys does not stop them.
   */
  stranger: { max: 60, window: MINUTE },
} as const;

/** Counts one use, and says no once the share of this window is used up. */
export async function count(
  { now, rates }: Together,
  kind: keyof typeof RATES,
  key: string
) {
  const { max, window } = RATES[kind];
  const slot = Math.floor(now().getTime() / window);
  const rate = await upsert(() =>
    rates.findOneAndUpdate(
      { _id: `${kind}:${key}:${slot}` },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date((slot + 2) * window) },
      },
      { returnDocument: "after", upsert: true }
    )
  );
  if ((rate?.count ?? 0) > max) {
    throw new TogetherProblem(429, "That was a lot at once. Wait a moment.");
  }
}
