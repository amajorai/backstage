// biome-ignore-all lint/suspicious/noMisplacedAssertion: socialTest runs its callback inside a test
import { expect } from "bun:test";
import { cancelPost, confirmTarget, editPost, retryTarget } from "./posts";
import { claimNext, deliver, recoverLost, startScheduler } from "./scheduler";
import {
  ANN,
  type Bench,
  HOUR,
  MINUTE,
  pngOf,
  socialTest,
  until,
} from "./testing/bench";

const PUT = "/xrpc/com.atproto.repo.putRecord";
const UPLOAD = "/xrpc/com.atproto.repo.uploadBlob";
const STATUSES = "/api/v1/statuses";

/** A post to Bluesky whose time has come. */
async function duePost(bench: Bench, picture = false) {
  const account = await bench.linkBluesky();
  const media = picture ? await bench.upload(pngOf(80, 60)) : null;
  const id = await bench.schedule([account._id], {
    mediaId: media?._id ?? null,
  });
  bench.clock.at += 10 * MINUTE;
  return { account, id };
}

async function claim({ social }: Bench) {
  const job = await claimNext(social);
  if (!job) {
    throw new Error("Nothing was due.");
  }
  return job;
}

socialTest("goes out at its time, once", async (bench) => {
  const { clock, linkBluesky, networks, readTarget, schedule, sendDue } = bench;
  const account = await linkBluesky();
  const id = await schedule([account._id], { text: "On stage tonight" });
  clock.at += 9 * MINUTE;
  expect(await sendDue()).toBe(0);
  clock.at += MINUTE;
  expect(await sendDue()).toBe(1);
  expect(await sendDue()).toBe(0);
  expect(networks.posts.map((post) => post.text)).toEqual(["On stage tonight"]);
  const target = await readTarget(id);
  expect(target.status).toBe("posted");
  expect(target.link).toBe(
    `https://bsky.app/profile/did:plc:ann/post/${target.key}`
  );
});

socialTest("only one of many servers gets a post", async (bench) => {
  await duePost(bench);
  const jobs = await Promise.all(
    Array.from({ length: 12 }, () => claimNext(bench.social))
  );
  expect(jobs.filter(Boolean)).toHaveLength(1);
});

socialTest("three servers at work send every post once", async (bench) => {
  const { clock, linkBluesky, networks, schedule, social } = bench;
  const account = await linkBluesky();
  const texts = Array.from({ length: 8 }, (_, index) => `Post ${index}`);
  for (const text of texts) {
    await schedule([account._id], { text });
  }
  clock.at += 10 * MINUTE;
  const servers = [1, 2, 3].map(() => startScheduler(social));
  await until(
    async () =>
      (await social.posts.countDocuments({ "targets.status": "posted" })) === 8
  );
  await Promise.all(servers.map((server) => server.stop()));
  expect(networks.posts.map((post) => post.text).sort()).toEqual(texts);
  expect(networks.sent(PUT)).toBe(8);
});

socialTest(
  "a server lost before publishing: goes again, once",
  async (bench) => {
    const { clock, networks, readTarget, sendDue, social } = bench;
    const { id } = await duePost(bench);
    await claim(bench);
    clock.at += 80_000;
    await recoverLost(social);
    expect((await readTarget(id)).status).toBe("sending");
    clock.at += 11_000;
    expect(await sendDue()).toBe(1);
    expect((await readTarget(id)).status).toBe("posted");
    expect(networks.sent(PUT)).toBe(1);
  }
);

socialTest(
  "a server lost while publishing: nobody sends again",
  async (bench) => {
    const { clock, networks, readTarget, sendDue, social } = bench;
    const { account, id } = await duePost(bench);
    const answer = networks.hold(PUT);
    const work = deliver(social, await claim(bench));
    await until(() => networks.posts.length === 1);
    clock.at += 91_000;
    expect(await sendDue()).toBe(0);
    expect((await readTarget(id)).status).toBe("unknown");
    clock.at += 3 * HOUR;
    expect(await sendDue()).toBe(0);
    const input = { accountId: account._id, checked: false };
    await expect(retryTarget(social, ANN, id, input)).rejects.toThrow(
      "changed"
    );
    // The server was only slow after all: its answer settles the question.
    answer();
    await work;
    expect((await readTarget(id)).status).toBe("posted");
    expect(networks.sent(PUT)).toBe(1);
  }
);

socialTest("a stalled server that wakes up sends nothing", async (bench) => {
  const { clock, networks, readTarget, sendDue, social } = bench;
  const { id } = await duePost(bench, true);
  const wake = networks.hold(UPLOAD);
  const stalled = deliver(social, await claim(bench));
  await until(() => networks.sent(UPLOAD) === 1);
  clock.at += 91_000;
  await recoverLost(social);
  const other = await claim(bench);
  wake();
  await stalled;
  expect(networks.sent(PUT)).toBe(0);
  await deliver(social, other);
  expect((await readTarget(id)).status).toBe("posted");
  expect(await sendDue()).toBe(0);
  expect(networks.sent(PUT)).toBe(1);
});

socialTest("a lost answer is never sent again alone", async (bench) => {
  const { clock, networks, readTarget, sendDue, social } = bench;
  const { account, id } = await duePost(bench, true);
  networks.trouble(PUT, "lost");
  await sendDue();
  const before = await readTarget(id);
  expect(before.status).toBe("unknown");
  expect(before.error).toBe("Bluesky did not answer. It may be public.");
  clock.at += 2 * HOUR;
  expect(await sendDue()).toBe(0);
  expect(networks.sent(PUT)).toBe(1);
  // The person looked and wants it again. The same key keeps it one post.
  await retryTarget(social, ANN, id, { accountId: account._id, checked: true });
  expect(await sendDue()).toBe(1);
  const after = await readTarget(id);
  expect(after.status).toBe("posted");
  expect(after.key).toBe(before.key);
  expect(networks.posts).toHaveLength(1);
});

socialTest(
  "a server error may hide a post, so a person decides",
  async (bench) => {
    const { networks, readTarget, sendDue, social } = bench;
    const { account, id } = await duePost(bench);
    networks.trouble(PUT, { posts: true, status: 502 });
    await sendDue();
    expect((await readTarget(id)).status).toBe("unknown");
    expect(await sendDue()).toBe(0);
    await confirmTarget(social, ANN, id, account._id);
    expect((await readTarget(id)).status).toBe("posted");
    expect(await sendDue()).toBe(0);
    expect(networks.sent(PUT)).toBe(1);
  }
);

socialTest(
  "a busy network is asked again later with the same key",
  async (bench) => {
    const { clock, linkByPage, networks, readTarget, schedule, sendDue } =
      bench;
    const account = await linkByPage("mastodon");
    const id = await schedule([account._id]);
    clock.at += 10 * MINUTE;
    networks.trouble(STATUSES, { status: 429 });
    expect(await sendDue()).toBe(1);
    expect(await readTarget(id)).toMatchObject({
      error: "Mastodon asked us to slow down.",
      status: "scheduled",
    });
    clock.at += MINUTE;
    expect(await sendDue()).toBe(1);
    expect((await readTarget(id)).status).toBe("posted");
    const keys = networks.calls
      .filter((call) => call.path === STATUSES)
      .map((call) => call.headers["idempotency-key"]);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
  }
);

socialTest(
  "three tries, then it has failed and can be tried again",
  async (bench) => {
    const { clock, networks, readTarget, sendDue, social } = bench;
    const { account, id } = await duePost(bench, true);
    const down = { status: 503 };
    networks.trouble(UPLOAD, down, down, down);
    await sendDue();
    clock.at += MINUTE;
    await sendDue();
    clock.at += 5 * MINUTE;
    await sendDue();
    expect((await readTarget(id)).status).toBe("failed");
    clock.at += HOUR;
    expect(await sendDue()).toBe(0);
    await retryTarget(social, ANN, id, {
      accountId: account._id,
      checked: false,
    });
    await sendDue();
    expect((await readTarget(id)).status).toBe("posted");
    expect(networks.sent(PUT)).toBe(1);
  }
);

socialTest(
  "an ended login is renewed once, then the account is",
  async (bench) => {
    const { networks, readTarget, sendDue, social } = bench;
    const { account, id } = await duePost(bench);
    networks.trouble(PUT, { status: 401 });
    expect(await sendDue()).toBe(2);
    expect((await readTarget(id)).status).toBe("posted");
    expect(networks.posts).toHaveLength(1);

    const second = await bench.schedule([account._id]);
    bench.clock.at += 10 * MINUTE;
    networks.trouble(PUT, { status: 401 }, { status: 401 });
    expect(await sendDue()).toBe(2);
    expect((await readTarget(second)).status).toBe("failed");
    const now = await social.accounts.findOne({ _id: account._id });
    expect(now?.status).toBe("expired");
    expect(networks.posts).toHaveLength(1);
  }
);

socialTest("a refusal is final and says why", async (bench) => {
  const { networks, readTarget, sendDue } = bench;
  const { id } = await duePost(bench);
  networks.trouble(PUT, {
    body: { message: "Duplicate words" },
    status: 400,
  });
  await sendDue();
  expect(await readTarget(id)).toMatchObject({
    error: "Bluesky said: Duplicate words",
    status: "failed",
  });
});

socialTest("cancel still works while the file goes up", async (bench) => {
  const { networks, readTarget, sendDue, social } = bench;
  const { id } = await duePost(bench, true);
  const go = networks.hold(UPLOAD);
  const work = deliver(social, await claim(bench));
  await until(() => networks.sent(UPLOAD) === 1);
  await cancelPost(social, ANN, id);
  go();
  await work;
  expect((await readTarget(id)).status).toBe("cancelled");
  expect(await sendDue()).toBe(0);
  expect(networks.sent(PUT)).toBe(0);
});

socialTest(
  "cancel and edit come too late once it is on its way",
  async (bench) => {
    const { clock, networks, readTarget, social } = bench;
    const { account, id } = await duePost(bench);
    const { version } = await readTarget(id);
    const go = networks.hold(PUT);
    const work = deliver(social, await claim(bench));
    await until(() => networks.sent(PUT) === 1);
    await expect(cancelPost(social, ANN, id)).rejects.toThrow("on its way out");
    await expect(
      editPost(social, ANN, id, version, {
        alt: "",
        dueAt: new Date(clock.at + HOUR),
        mediaId: null,
        targets: [{ accountId: account._id, text: "Other words" }],
        text: "Other words",
      })
    ).rejects.toThrow("already went out");
    go();
    await work;
    expect((await readTarget(id)).status).toBe("posted");
  }
);

socialTest("an hour late it asks instead of posting", async (bench) => {
  const { account, id } = await duePost(bench);
  const { clock, networks, readTarget, sendDue, social } = bench;
  clock.at += HOUR + MINUTE;
  await sendDue();
  expect((await readTarget(id)).status).toBe("failed");
  expect(networks.posts).toHaveLength(0);
  await retryTarget(social, ANN, id, {
    accountId: account._id,
    checked: false,
  });
  await sendDue();
  expect(networks.posts).toHaveLength(1);
});

socialTest(
  "one network that says no does not hold up the others",
  async (bench) => {
    const { clock, linkBluesky, linkByPage, networks, readTarget } = bench;
    const accounts = [await linkBluesky(), await linkByPage("mastodon")];
    const id = await bench.schedule(accounts.map((account) => account._id));
    clock.at += 10 * MINUTE;
    networks.trouble(PUT, { status: 400 });
    expect(await bench.sendDue()).toBe(2);
    expect((await readTarget(id, 0)).status).toBe("failed");
    expect((await readTarget(id, 1)).status).toBe("posted");
  }
);
