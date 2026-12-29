// biome-ignore-all lint/suspicious/noMisplacedAssertion: socialTest runs its callback inside a test
import { expect, spyOn } from "bun:test";
import {
  finishLink,
  linkWithPassword,
  listAccounts,
  openAccount,
  publicAccount,
  renewIdle,
  startLink,
} from "./accounts";
import { ANN, HOUR, MINUTE, SITE, socialTest } from "./testing/bench";
import { FAKE_PASSWORD } from "./testing/fake-networks";

const RENEW = "/xrpc/com.atproto.server.refreshSession";
const SECRETS = /access-secret|refresh-secret|app-secret|abcd-efgh/;

socialTest(
  "no token is readable in the database, the answer or the log",
  async (bench) => {
    const { db, linkBluesky, linkByPage, social } = bench;
    const logs = (["log", "warn", "error"] as const).map((kind) =>
      spyOn(console, kind)
    );
    await linkBluesky();
    await linkByPage("mastodon");
    await linkByPage("x");
    await linkByPage("linkedin");
    await startLink(social, ANN, "x", "");
    const collections = await db.collections();
    const stored = await Promise.all(
      collections.map((collection) => collection.find().toArray())
    );
    expect(stored.flat().length).toBeGreaterThan(5);
    expect(JSON.stringify(stored)).not.toMatch(SECRETS);
    const accounts = await listAccounts(social, ANN);
    expect(new Set(accounts.map((account) => account.name))).toEqual(
      new Set([
        "@ann.bsky.social",
        `@ann@${new URL(bench.networks.origin).host}`,
        "@ann",
        "Ann Example",
      ])
    );
    const shown = JSON.stringify(accounts.map(publicAccount));
    expect(shown).not.toMatch(SECRETS);
    expect(shown).not.toContain("secret");
    for (const log of logs) {
      expect(JSON.stringify(log.mock.calls)).not.toMatch(SECRETS);
      log.mockRestore();
    }
    // They still open for the server itself.
    const [first] = accounts;
    const { tokens } = await openAccount(social, first?._id ?? "");
    expect(tokens.access).toMatch(SECRETS);
  }
);

socialTest(
  "a Mastodon server brings its own limits",
  async ({ linkByPage }) => {
    const { limits } = await linkByPage("mastodon");
    expect(limits).toMatchObject({
      altCharacters: 900,
      characters: 700,
      imageBytes: 9_000_000,
    });
  }
);

socialTest(
  "linking twice keeps one account",
  async ({ linkBluesky, social }) => {
    const first = await linkBluesky();
    const second = await linkBluesky();
    expect(second._id).toBe(first._id);
    expect(second.secret).not.toBe(first.secret);
    expect(await social.accounts.countDocuments()).toBe(1);
  }
);

socialTest("Bluesky takes an app password, not the real one", async (bench) => {
  const { networks, social } = bench;
  const link = (handle: string, password: string) =>
    linkWithPassword(social, ANN, { handle, password });
  await expect(link("ann.bsky.social", "my real password")).rejects.toThrow(
    "not an app password"
  );
  await expect(link("ann", FAKE_PASSWORD)).rejects.toThrow(
    "full Bluesky handle"
  );
  expect(networks.calls).toHaveLength(0);
  networks.trouble("/xrpc/com.atproto.server.createSession", {
    body: { error: "AuthenticationRequired" },
    status: 401,
  });
  await expect(link("ann.bsky.social", FAKE_PASSWORD)).rejects.toThrow(
    "does not know this handle"
  );
  expect(await social.accounts.countDocuments()).toBe(0);
});

socialTest(
  "a sign-in works once, soon, and for who started it",
  async (bench) => {
    const { clock, networks, social } = bench;
    const start = async () => {
      const page = new URL(await startLink(social, ANN, "x", ""));
      expect(page.searchParams.get("redirect_uri")).toBe(
        `${SITE}/api/social/callback/x`
      );
      return { code: "code", state: page.searchParams.get("state") ?? "" };
    };
    const input = await start();
    await expect(finishLink(social, "user-bob", "x", input)).rejects.toThrow(
      "no longer good"
    );
    await expect(finishLink(social, ANN, "linkedin", input)).rejects.toThrow();
    await finishLink(social, ANN, "x", input);
    await expect(finishLink(social, ANN, "x", input)).rejects.toThrow(
      "no longer good"
    );
    const late = await start();
    clock.at += 16 * MINUTE;
    await expect(finishLink(social, ANN, "x", late)).rejects.toThrow();
    expect(networks.sent("/2/oauth2/token")).toBe(1);
    await expect(
      startLink(social, ANN, "mastodon", "https://evil.example")
    ).rejects.toThrow("one of the servers");
  }
);

socialTest("a login is renewed once, whoever asks", async (bench) => {
  const { clock, linkBluesky, networks, social } = bench;
  const { _id } = await linkBluesky();
  await openAccount(social, _id);
  expect(networks.sent(RENEW)).toBe(0);
  clock.at += 2 * HOUR;
  const opened = await Promise.all(
    [1, 2, 3].map(() => openAccount(social, _id))
  );
  expect(new Set(opened.map(({ tokens }) => tokens.access)).size).toBe(1);
  expect(networks.sent(RENEW)).toBe(1);
});

socialTest("a login that nobody uses is renewed in time", async (bench) => {
  const { clock, linkBluesky, networks, social } = bench;
  await linkBluesky();
  await renewIdle(social);
  expect(networks.sent(RENEW)).toBe(0);
  clock.at += 15 * 24 * HOUR;
  await renewIdle(social);
  await renewIdle(social);
  expect(networks.sent(RENEW)).toBe(1);
});

socialTest(
  "a login the network ended is marked, a short outage is not",
  async (bench) => {
    const { clock, linkBluesky, networks, social } = bench;
    const { _id } = await linkBluesky();
    clock.at += 2 * HOUR;
    networks.trouble(RENEW, { status: 503 }, { status: 401 });
    await expect(openAccount(social, _id)).rejects.toThrow("had a problem");
    expect((await social.accounts.findOne({ _id }))?.status).toBe("ok");
    await expect(openAccount(social, _id)).rejects.toThrow("ended the login");
    expect((await social.accounts.findOne({ _id }))?.status).toBe("expired");
  }
);
