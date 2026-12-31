import { afterAll, beforeAll, expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { openProblems, prepareProblems, problemFilter } from "../problems/log";
import { problemsRouter } from "./problems";

const uri = process.env.QUOTA_TEST_MONGO_URL;
if (!uri && process.env.CI) {
  throw new Error("QUOTA_TEST_MONGO_URL is required in CI");
}
const mongo = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
const database = mongo.db(
  `problems_${crypto.randomUUID().replaceAll("-", "")}`
);
const lines = openProblems(database);
let clock = 0;
const router = problemsRouter(lines, () => clock);

beforeAll(async () => {
  if (uri) {
    await mongo.connect();
    await prepareProblems(lines);
  }
});
afterAll(async () => {
  if (uri) {
    await database.dropDatabase();
    await mongo.close();
  }
});

/** Like a real client, it tells the size; `sized: false` is one that does not. */
const send = async (body: unknown, sized = true) => {
  const text = JSON.stringify(body);
  const response = await router.request("/", {
    body: text,
    headers: {
      "Content-Type": "application/json",
      ...(sized && { "Content-Length": String(text.length) }),
    },
    method: "POST",
  });
  return { body: await response.json(), status: response.status };
};
const RECORD = {
  errorId: "ab12cd34",
  event: "desktop_error",
  level: "error",
  steps: ["opened a project", "exported"],
  time: "2020-01-01T00:00:00.000Z",
};

// These need a real MongoDB; in CI the variable must be set.
test.skipIf(!uri)("a line is kept and found by its error id", async () => {
  const before = Date.now();
  expect(await send({ log: "app log", record: RECORD })).toEqual({
    body: { kept: true },
    status: 200,
  });
  const found = await lines.find(problemFilter({ id: "ab12cd34" })).toArray();
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({
    event: "desktop_error",
    hasLog: true,
    log: "app log",
    steps: RECORD.steps,
  });
  // The 30 days start now, whatever time the line says.
  expect(found[0]?.at.getTime()).toBeGreaterThanOrEqual(before);
});

test.skipIf(!uri)("what is no line is refused and not kept", async () => {
  const kept = await lines.countDocuments();
  for (const record of [
    undefined,
    { errorId: "ab12cd34" },
    { ...RECORD, $where: "1" },
    { ...RECORD, "a.b": "1" },
    { ...RECORD, _id: "1" },
    { ...RECORD, at: "2099-01-01" },
    { ...RECORD, nested: { $gt: "" } },
  ]) {
    expect((await send({ record })).status).toBe(400);
  }
  // Without the padding this is a good line, so only the size can refuse it.
  const large = { padding: "x".repeat(600_000), record: RECORD };
  expect((await send(large)).status).toBe(413);
  expect((await send(large, false)).status).toBeGreaterThanOrEqual(400);
  expect(await lines.countDocuments()).toBe(kept);
});

test.skipIf(!uri)("a flood is stopped until the next minute", async () => {
  clock = 60_000;
  const answers = await Promise.all(
    Array.from({ length: 125 }, () => send({ record: RECORD }))
  );
  expect(answers.filter(({ status }) => status === 429)).toHaveLength(5);
  clock = 120_000;
  expect((await send({ record: RECORD })).status).toBe(200);
});
