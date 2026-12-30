import { createHash } from "node:crypto";
import { downloadEmailDatabase } from "./download-email-database";

let indexes: Promise<unknown> | undefined;

async function budgets() {
  const client = await downloadEmailDatabase();
  return client.collection<{
    _id: string;
    count: number;
    expiresAt: Date;
  }>("download_email_budgets");
}

/** The counter of one address on the UTC day of `at`. */
function recipientId(email: string, at: Date): string {
  const recipient = createHash("sha256")
    .update(email.toLowerCase())
    .digest("hex");
  return `recipient:${at.toISOString().slice(0, 10)}:${recipient}`;
}

/**
 * Gives back what `reserveDownloadEmail` took from an address at `at`, for a
 * mail that was refused and so never sent. The shared limit keeps its count:
 * it also limits how often a day the mail service is asked at all.
 */
export async function returnDownloadEmail(
  email: string,
  at: Date
): Promise<void> {
  await (await budgets()).updateOne(
    { _id: recipientId(email, at), count: { $gt: 0 } },
    { $inc: { count: -1 } }
  );
}

export async function reserveDownloadEmail(
  email: string,
  now = new Date()
): Promise<boolean> {
  const counters = await budgets();
  indexes ??= counters
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error) => {
      indexes = undefined;
      throw error;
    });
  await indexes;
  const day = now.toISOString().slice(0, 10);
  const expiresAt = new Date(now.getTime() + 48 * 3_600_000);
  async function reserve(id: string, limit: number) {
    const filter = { _id: id, count: { $lt: limit } };
    try {
      const result = await counters.updateOne(
        filter,
        { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
        { upsert: true }
      );
      return result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== 11_000
      ) {
        throw error;
      }
      // A first-use race can lose the insert while capacity still remains.
      const result = await counters.updateOne(filter, { $inc: { count: 1 } });
      return result.modifiedCount === 1;
    }
  }
  return (
    (await reserve(recipientId(email, now), 3)) &&
    (await reserve(`global:${day}`, 500))
  );
}
