import {
  afterEach,
  beforeEach,
  expect,
  type Mock,
  spyOn,
  test,
} from "bun:test";
import { createHash, sign } from "node:crypto";
import { togetherRouter } from "../routes/together";
import { readTogetherConfig, type TogetherConfig } from "./config";
import { readPass, seatIdOf, signPass, teamIdOf } from "./pass";
import { goodSettings, newEndpoint } from "./testing/bench";

let log: Mock<typeof console.error>;
beforeEach(() => {
  log = spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  log.mockRestore();
});

function goodConfig(): TogetherConfig {
  const config = readTogetherConfig(goodSettings());
  if (!config) {
    throw new Error("The settings of the test are not complete.");
  }
  return config;
}

const passOf = () => ({
  endpoint: newEndpoint(),
  exp: 1_900_000_000,
  seat: seatIdOf("activation"),
  team: teamIdOf("key"),
});

test("every route answers 503 while a needed setting is missing", async () => {
  for (const name of [
    "POLAR_ACCESS_TOKEN",
    "TOGETHER_BENEFIT_IDS",
    "TOGETHER_SIGNING_KEY",
  ] as const) {
    expect(readTogetherConfig({ ...goodSettings(), [name]: undefined })).toBe(
      null
    );
  }
  const router = togetherRouter(null, () => Promise.resolve("a@b.c"));
  for (const [method, path] of [
    ["POST", "/seat"],
    ["POST", "/guest"],
    ["POST", "/relay-access"],
    ["GET", "/team"],
    ["POST", "/team/release"],
  ] as const) {
    const answer = await router.request(path, { method });
    expect(answer.status).toBe(503);
    expect(await answer.json()).toHaveProperty("error");
  }
});

test("a bad signing key turns it off and stays out of the log", () => {
  for (const key of ["short", `${"A".repeat(43)}=`, "!".repeat(43)]) {
    log.mockClear();
    expect(
      readTogetherConfig({ ...goodSettings(), TOGETHER_SIGNING_KEY: key })
    ).toBe(null);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(key);
  }
});

test("only https relays with a region count", () => {
  const config = readTogetherConfig({
    ...goodSettings(),
    TOGETHER_RELAYS:
      "eu=https://relay-eu.example/, us=http://relay-us.example, https://a.example, ap=relay",
  });
  expect(config?.relays).toEqual([
    { region: "eu", url: "https://relay-eu.example" },
  ]);
  expect(
    readTogetherConfig({ ...goodSettings(), TOGETHER_RELAYS: undefined })
      ?.relays
  ).toEqual([]);
});

test("a short relay token is not used", () => {
  const settings = { ...goodSettings(), TOGETHER_RELAY_TOKEN: "guess-me" };
  expect(readTogetherConfig(settings)?.relayToken).toBe(null);
  expect(JSON.stringify(log.mock.calls)).not.toContain("guess-me");
});

test("the ids of a team and a seat are half a SHA-256", () => {
  const half = (text: string) =>
    createHash("sha256").update(text).digest("hex").slice(0, 32);
  expect(teamIdOf("key-id")).toBe(half("team:key-id"));
  expect(seatIdOf("activation-id")).toBe(half("seat:activation-id"));
});

test("a pass reads back, and only as it was signed", () => {
  const { publicKey, signingKey } = goodConfig();
  const pass = passOf();
  const text = signPass(signingKey, pass);
  const [payload = "", signature = ""] = text.split(".");
  expect(text).not.toContain("=");
  expect(
    JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  ).toEqual({ v: 1, ...pass });
  expect(readPass(publicKey, text)).toEqual(pass);

  const longer = Buffer.from(
    JSON.stringify({ v: 1, ...pass, exp: pass.exp + 1 })
  ).toString("base64url");
  expect(readPass(publicKey, `${longer}.${signature}`)).toBe(null);
  expect(readPass(goodConfig().publicKey, text)).toBe(null);
  for (const junk of ["", ".", payload, `${text}.`, ` ${text}`, `${text}=`]) {
    expect(readPass(publicKey, junk)).toBe(null);
  }
});

test("a signed text that is no pass is refused", () => {
  const { publicKey, signingKey } = goodConfig();
  const pass = passOf();
  for (const content of [
    "not json",
    JSON.stringify({ v: 2, ...pass }),
    JSON.stringify({ v: 1, ...pass, endpoint: "ABC" }),
    JSON.stringify({ v: 1, ...pass, exp: "soon" }),
  ]) {
    const payload = Buffer.from(content).toString("base64url");
    const signature = sign(null, Buffer.from(payload), signingKey);
    const text = `${payload}.${signature.toString("base64url")}`;
    expect(readPass(publicKey, text)).toBe(null);
  }
});
