import { createHash } from "node:crypto";
import type { Db } from "mongodb";

/** Mails one address can get on a UTC day. */
const PER_ADDRESS = 3;
/** Mails everybody together can get on a UTC day. */
const PER_DAY = 500;
const KEEP_MS = 48 * 3_600_000;

interface BudgetDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

/** The counter of one address on the UTC day of `at`. */
function recipientId(email: string, at: Date): string {
  const recipient = createHash("sha256")
    .update(email.toLowerCase())
    .digest("hex");
  return `recipient:${at.toISOString().slice(0, 10)}:${recipient}`;
}

/** The daily limits of the download mail. The database holds them. */
export function downloadEmailBudget(db: Db) {
  const counters = db.collection<BudgetDoc>("download_email_budgets");

  async function take(id: string, limit: number, now: Date) {
    const filter = { _id: id, count: { $lt: limit } };
    try {
      const result = await counters.updateOne(
        filter,
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date(now.getTime() + KEEP_MS) },
        },
        { upsert: true }
      );
      return result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 11_000) {
        throw error;
      }
      // A first-use race can lose the insert while capacity still remains.
      const result = await counters.updateOne(filter, { $inc: { count: 1 } });
      return result.modifiedCount === 1;
    }
  }

  return {
    /**
     * Gives back what `reserve` took from an address at `at`, for a mail that
     * was refused and so never sent. The shared limit keeps its count: it also
     * limits how often a day the mail service is asked at all.
     */
    giveBack: async (email: string, at: Date): Promise<void> => {
      await counters.updateOne(
        { _id: recipientId(email, at), count: { $gt: 0 } },
        { $inc: { count: -1 } }
      );
    },
    /** Makes the index. Safe to run on every start. */
    prepare: async (): Promise<void> => {
      await counters.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    },
    /** Counts one mail to `email`, or says no when a limit is reached. */
    reserve: async (email: string, now: Date): Promise<boolean> =>
      (await take(recipientId(email, now), PER_ADDRESS, now)) &&
      (await take(`global:${now.toISOString().slice(0, 10)}`, PER_DAY, now)),
  };
}

export type DownloadEmailBudget = Pick<
  ReturnType<typeof downloadEmailBudget>,
  "giveBack" | "reserve"
>;
