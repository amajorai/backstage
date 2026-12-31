import { test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { togetherRouter } from "../../routes/together";
import { readTogetherConfig, type TogetherSettings } from "../config";
import { openTogether, prepareTogether } from "../store";
import { type FakeKey, POLAR_TOKEN, startFakePolar } from "./fake-polar";

export const HOUR = 3_600_000;
export const TEAM_BENEFIT = "team-benefit";
export const OWNER = "owner@example.com";
export const RELAY_TOKEN = "relay-token-0123456789-0123456789";
const TIMEOUT = 20_000;

/** The id of a computer, as iroh writes it. */
export const newEndpoint = () => randomBytes(32).toString("hex");

export const goodSettings = (): TogetherSettings => ({
  POLAR_ACCESS_TOKEN: POLAR_TOKEN,
  TOGETHER_BENEFIT_IDS: `older-team-benefit, ${TEAM_BENEFIT}`,
  TOGETHER_RELAYS: "eu=https://relay-eu.example, us=https://relay-us.example",
  TOGETHER_RELAY_TOKEN: RELAY_TOKEN,
  TOGETHER_SIGNING_KEY: randomBytes(32).toString("base64url"),
});

export interface Answer {
  body: Record<string, unknown>;
  status: number;
}

const readAnswer = async (response: Response): Promise<Answer> => ({
  body: (await response.json()) as Answer["body"],
  status: response.status,
});

async function openBench(uri: string) {
  const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongo.db(`together_${randomUUID().replaceAll("-", "")}`);
  // Whole seconds, as a pass has them.
  const clock = { at: Math.ceil(Date.now() / 1000) * 1000 };
  const now = () => new Date(clock.at);
  const polar = startFakePolar(now);
  const config = readTogetherConfig(goodSettings());
  if (!config) {
    throw new Error("The settings of the test are not complete.");
  }
  const together = openTogether(db, config, { fetch: polar.fetch, now });
  await prepareTogether(together);
  const person: { email: string | null } = { email: null };
  const router = togetherRouter(together, () => Promise.resolve(person.email));

  const send = (path: string, init?: RequestInit) =>
    Promise.resolve(router.request(path, init));
  const post = async (path: string, body: unknown): Promise<Answer> => {
    const response = await send(path, {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    return await readAnswer(response);
  };

  return {
    /** Adds a license key to Polar with that many computers on it. */
    addKey: (computers = 1, change: Partial<FakeKey> = {}): FakeKey => {
      polar.customers.set(OWNER, "customer-owner");
      const key: FakeKey = {
        activations: Array.from({ length: computers }, (_, index) => ({
          created_at: new Date(clock.at - index * HOUR).toISOString(),
          id: randomUUID(),
          label: `Computer ${index + 1}`,
        })),
        benefit_id: TEAM_BENEFIT,
        customer_id: "customer-owner",
        expires_at: null,
        id: randomUUID(),
        key: `BACKSTAGE-${randomUUID().toUpperCase()}`,
        limit_activations: 5,
        status: "granted",
        ...change,
      };
      polar.keys.push(key);
      return key;
    },
    clock,
    close: async () => {
      await db.dropDatabase();
      await mongo.close();
    },
    guest: (pass: unknown, endpointId = newEndpoint()) =>
      post("/guest", { endpointId, pass }),
    person,
    polar,
    post,
    /** What the relay hears about a computer. */
    relay: async (endpointId: string, token = RELAY_TOKEN) => {
      const response = await send("/relay-access", {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Iroh-Endpoint-Id": endpointId,
        },
        method: "POST",
      });
      return `${response.status} ${await response.text()}`;
    },
    seat: (key: FakeKey, endpointId = newEndpoint(), computer = 0) =>
      post("/seat", {
        activationId: key.activations[computer]?.id ?? randomUUID(),
        endpointId,
        licenseKey: key.key,
      }),
    team: async () => readAnswer(await send("/team")),
    together,
  };
}

export type Bench = Awaited<ReturnType<typeof openBench>>;

/** A test with its own database, clock and Polar. Needs a real MongoDB. */
export function togetherTest(
  name: string,
  run: (bench: Bench) => Promise<void>
) {
  const uri = process.env.QUOTA_TEST_MONGO_URL;
  if (!uri) {
    // biome-ignore lint/suspicious/noSkippedTests: needs a real MongoDB
    test.skip(name, () => undefined);
    return;
  }
  test(
    name,
    async () => {
      const bench = await openBench(uri);
      try {
        await run(bench);
      } finally {
        await bench.close();
      }
    },
    TIMEOUT
  );
}
