import { afterAll, beforeAll, expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { downloadEmailBudget } from "./budget";

const uri = process.env.QUOTA_TEST_MONGO_URL;
if (!uri && process.env.CI) {
  throw new Error("QUOTA_TEST_MONGO_URL is required in CI");
}
const mongo = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
const database = mongo.db(
  `download_security_${crypto.randomUUID().replaceAll("-", "")}`
);
const budget = downloadEmailBudget(database);
const counters = database.collection<{ _id: string; count: number }>(
  "download_email_budgets"
);

beforeAll(async () => {
  if (uri) {
    await mongo.connect();
    await budget.prepare();
  }
});
afterAll(async () => {
  if (uri) {
    await database.dropDatabase();
    await mongo.close();
  }
});

// Skipped only on a computer without a test database: the limits are held by
// MongoDB's own atomic updates, so a fake database would prove nothing. In CI
// the variable must be set (see the check at the top).
test.skipIf(!uri)(
  "a refused mail is given back to its own address and day only",
  async () => {
    const at = new Date("2099-01-02T23:59:59Z");
    const email = "refused@example.com";
    for (let send = 0; send < 3; send++) {
      expect(await budget.reserve(email, at)).toBe(true);
    }
    expect(await budget.reserve(email, at)).toBe(false);
    await budget.giveBack("somebody-else@example.com", at);
    await budget.giveBack(email, new Date("2099-01-03T00:00:01Z"));
    expect(await budget.reserve(email, at)).toBe(false);
    await budget.giveBack("Refused@example.com", at);
    expect(await budget.reserve(email, at)).toBe(true);
    expect(await budget.reserve(email, at)).toBe(false);
  }
);

test.skipIf(!uri)(
  "concurrent sends cannot overspend recipient or shared daily send limits",
  async () => {
    const now = new Date("2099-02-03T12:00:00Z");
    const shared = { _id: "global:2099-02-03" };
    const results = await Promise.all(
      Array.from({ length: 100 }, () => budget.reserve("User@example.com", now))
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await budget.reserve("user@example.com", now)).toBe(false);
    expect((await counters.findOne(shared))?.count).toBe(3);

    await counters.updateOne(shared, { $set: { count: 499 } });
    const others = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        budget.reserve(`user-${index}@example.com`, now)
      )
    );
    expect(others.filter(Boolean)).toHaveLength(1);
    expect((await counters.findOne(shared))?.count).toBe(500);
  },
  30_000
);
