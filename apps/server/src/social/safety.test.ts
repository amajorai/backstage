import { expect, spyOn, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { readFileRange } from "../routes/social/send-media";
import { readSocialConfig } from "./config";
import { personOf } from "./person";
import { digest, seal, unseal } from "./seal";

const KEY = randomBytes(32);
const TOKEN_KEY = KEY.toString("base64");
const BASE = {
  CORS_ORIGIN: "https://backstage.test/",
  SOCIAL_BLUESKY_SERVICE: "https://bsky.social",
  SOCIAL_TOKEN_KEY: TOKEN_KEY,
};

test("a sealed value opens only with its key and for its purpose", () => {
  const sealed = seal(KEY, "account:ann", { access: "very-secret" });
  expect(sealed).not.toContain("very-secret");
  expect(seal(KEY, "account:ann", { access: "very-secret" })).not.toBe(sealed);
  expect(unseal<{ access: string }>(KEY, "account:ann", sealed)).toEqual({
    access: "very-secret",
  });
  expect(unseal(KEY, "account:bob", sealed)).toBeNull();
  expect(unseal(randomBytes(32), "account:ann", sealed)).toBeNull();
  const parts = sealed.split(".");
  parts[2] = Buffer.from("something else").toString("base64url");
  expect(unseal(KEY, "account:ann", parts.join("."))).toBeNull();
  expect(unseal(KEY, "account:ann", "nonsense")).toBeNull();
  expect(digest("state")).not.toContain("state");
});

test("without a key or a network the feature is off", () => {
  const quiet = spyOn(console, "error").mockImplementation(() => undefined);
  expect(readSocialConfig({ ...BASE, SOCIAL_TOKEN_KEY: undefined })).toBeNull();
  expect(readSocialConfig({ ...BASE, SOCIAL_TOKEN_KEY: "short" })).toBeNull();
  expect(JSON.stringify(quiet.mock.calls)).not.toContain('"short"');
  quiet.mockRestore();
  expect(
    readSocialConfig({ ...BASE, SOCIAL_BLUESKY_SERVICE: undefined })
  ).toBeNull();
});

test("a network without all its settings is not offered", () => {
  expect(readSocialConfig(BASE)?.networks).toEqual(["bluesky"]);
  expect(
    readSocialConfig({ ...BASE, SOCIAL_X_CLIENT_ID: "id" })?.networks
  ).toEqual(["bluesky"]);
  const all = readSocialConfig({
    ...BASE,
    SOCIAL_LINKEDIN_CLIENT_ID: "id",
    SOCIAL_LINKEDIN_CLIENT_SECRET: "secret",
    SOCIAL_MASTODON_SERVERS: "mastodon.social, https://fosstodon.org/",
    SOCIAL_X_CLIENT_ID: "id",
    SOCIAL_X_CLIENT_SECRET: "secret",
  });
  expect(all?.networks).toEqual(["bluesky", "mastodon", "x", "linkedin"]);
  expect(all?.mastodonServers).toEqual([
    "https://mastodon.social",
    "https://fosstodon.org",
  ]);
  expect(all?.siteOrigin).toBe("https://backstage.test");
});

test("in production a login never goes over plain http", () => {
  const plain = { ...BASE, SOCIAL_BLUESKY_SERVICE: "http://bsky.example" };
  expect(readSocialConfig({ ...plain, NODE_ENV: "production" })).toBeNull();
  expect(readSocialConfig({ ...plain, NODE_ENV: "test" })).not.toBeNull();
});

test("only the signed-in person, from our own pages, may change something", async () => {
  const origins = ["https://backstage.test"];
  const session = (emailVerified: boolean) => () =>
    Promise.resolve({ user: { emailVerified, id: "ann" } });
  const request = (method: string, headers: Record<string, string>) =>
    new Request("https://backstage.test/api/social", { headers, method });
  const own = { cookie: "session=1", origin: "https://backstage.test" };

  expect(await personOf(request("POST", own), session(true), origins)).toBe(
    "ann"
  );
  expect(
    await personOf(request("GET", { cookie: "a=1" }), session(true), origins)
  ).toBe("ann");
  expect(
    await personOf(request("POST", own), session(false), origins)
  ).toBeNull();
  expect(
    await personOf(
      request("POST", { ...own, origin: "https://evil.example" }),
      session(true),
      origins
    )
  ).toBeNull();
  expect(
    await personOf(request("POST", { cookie: "a=1" }), session(true), origins)
  ).toBeNull();
  expect(
    await personOf(request("GET", own), () => Promise.resolve(null), origins)
  ).toBeNull();
});

test("a player may ask for a stretch of a file", () => {
  expect(readFileRange("bytes=0-", 100)).toEqual({ end: 100, start: 0 });
  expect(readFileRange("bytes=10-19", 100)).toEqual({ end: 20, start: 10 });
  expect(readFileRange("bytes=-5", 100)).toEqual({ end: 100, start: 95 });
  expect(readFileRange("bytes=90-500", 100)).toEqual({ end: 100, start: 90 });
  expect(readFileRange("bytes=100-", 100)).toBeNull();
  expect(readFileRange("bytes=-", 100)).toBeNull();
  expect(readFileRange("lines=1-2", 100)).toBeNull();
});
