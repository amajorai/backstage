import {
  afterAll,
  beforeAll,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
import { MongoClient } from "mongodb";

const uri = process.env.QUOTA_TEST_MONGO_URL;
if (!uri && process.env.CI) {
  throw new Error("QUOTA_TEST_MONGO_URL is required in CI");
}
const mongo = uri ? new MongoClient(uri) : null;
const database = mongo?.db(
  `download_security_${crypto.randomUUID().replaceAll("-", "")}`
);
// A copy: bun changes the imported namespace in place when it mocks a module.
const earlierDatabase = { ...(await import("./download-email-database")) };
mock.module("./download-email-database", () => ({
  downloadEmailDatabase: async () => database,
}));
const { reserveDownloadEmail, returnDownloadEmail } = await import(
  "./download-email-budget"
);
beforeAll(async () => {
  await mongo?.connect();
});
afterAll(async () => {
  setSystemTime();
  mock.module("./download-email-database", () => earlierDatabase);
  await database?.dropDatabase();
  await mongo?.close();
});
test.skipIf(!uri)(
  "a refused mail is given back to its own address and day only",
  async () => {
    const at = new Date("2099-01-02T23:59:59Z");
    const email = "refused@example.com";
    for (let send = 0; send < 3; send++) {
      expect(await reserveDownloadEmail(email, at)).toBe(true);
    }
    expect(await reserveDownloadEmail(email, at)).toBe(false);
    await returnDownloadEmail("somebody-else@example.com", at);
    await returnDownloadEmail(email, new Date("2099-01-03T00:00:01Z"));
    expect(await reserveDownloadEmail(email, at)).toBe(false);
    await returnDownloadEmail("Refused@example.com", at);
    expect(await reserveDownloadEmail(email, at)).toBe(true);
    expect(await reserveDownloadEmail(email, at)).toBe(false);
  }
);
// Skipped only on a computer without a test database: the limits are held by
// MongoDB's own atomic updates, so a fake database would prove nothing. In CI
// the variable must be set (see the check at the top).
test.skipIf(!uri)(
  "concurrent sends cannot overspend recipient or shared daily send limits",
  async () => {
    if (!database) {
      throw new Error("Missing test database");
    }
    // The budgets are per UTC day: at noon the day cannot end during the test.
    const noon = new Date();
    noon.setUTCHours(12, 0, 0, 0);
    setSystemTime(noon);
    const day = noon.toISOString().slice(0, 10);
    const results = await Promise.all(
      Array.from({ length: 100 }, () =>
        reserveDownloadEmail("User@example.com")
      )
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await reserveDownloadEmail("user@example.com")).toBe(false);
    expect(
      (
        await database
          .collection<{ _id: string; count: number }>("download_email_budgets")
          .findOne({ _id: `global:${day}` })
      )?.count
    ).toBe(3);
    await database
      .collection<{ _id: string; count: number }>("download_email_budgets")
      .updateOne({ _id: `global:${day}` }, { $set: { count: 499 } });
    const global = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        reserveDownloadEmail(`user-${index}@example.com`)
      )
    );
    expect(global.filter(Boolean)).toHaveLength(1);
    expect(
      (
        await database
          .collection<{ _id: string; count: number }>("download_email_budgets")
          .findOne({ _id: `global:${day}` })
      )?.count
    ).toBe(500);
  },
  30_000
);
