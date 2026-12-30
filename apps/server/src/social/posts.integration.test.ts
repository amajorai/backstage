// biome-ignore-all lint/suspicious/noMisplacedAssertion: socialTest runs its callback inside a test
import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { cleanMedia } from "./media";
import {
  cancelPost,
  createPost,
  editPost,
  listPosts,
  readPost,
  retryTarget,
  unlinkAccount,
} from "./posts";
import {
  ANN,
  type Bench,
  HOUR,
  MINUTE,
  mp4Of,
  pngOf,
  socialTest,
} from "./testing/bench";

const DAY = 24 * HOUR;

function inputOf(bench: Bench, accountId: string, text = "Hello") {
  return {
    alt: "",
    dueAt: new Date(bench.clock.at + HOUR),
    mediaId: null,
    targets: [{ accountId, text }],
    text,
  };
}

socialTest("pressing Schedule twice makes one post", async (bench) => {
  const { linkBluesky, social } = bench;
  const account = await linkBluesky();
  const id = randomUUID();
  const input = inputOf(bench, account._id);
  await Promise.all([1, 2, 3].map(() => createPost(social, ANN, id, input)));
  await createPost(social, ANN, id, input);
  expect(await social.posts.countDocuments()).toBe(1);
  await expect(createPost(social, "user-bob", id, input)).rejects.toThrow();
});

socialTest(
  "another post under the same id is refused, not lost",
  async (bench) => {
    const { clock, linkBluesky, linkByPage, social } = bench;
    const [one, two] = [await linkBluesky(), await linkByPage("mastodon")];
    const id = randomUUID();
    const input = inputOf(bench, one._id);
    await createPost(social, ANN, id, input);
    for (const other of [
      { ...input, text: "Other words" },
      { ...input, dueAt: new Date(clock.at + 2 * HOUR) },
      { ...input, targets: [{ accountId: one._id, text: "Other words" }] },
      { ...input, targets: [{ accountId: two._id, text: "Hello" }] },
    ]) {
      await expect(createPost(social, ANN, id, other)).rejects.toThrow(
        "scheduled this post before"
      );
    }
    expect((await readPost(social, ANN, id)).text).toBe("Hello");

    // Each press of "Post now" has its own time, and is still one post.
    const now = randomUUID();
    const at = (ms: number) => ({ ...input, dueAt: new Date(clock.at + ms) });
    await createPost(social, ANN, now, at(0));
    clock.at += 30_000;
    await createPost(social, ANN, now, at(0));
    expect(await social.posts.countDocuments()).toBe(2);
  }
);

socialTest(
  "nothing is scheduled that a network would refuse",
  async (bench) => {
    const { linkBluesky, linkByPage, schedule, social, upload } = bench;
    const [bluesky, x] = [await linkBluesky(), await linkByPage("x")];
    const text = "a".repeat(290);
    const refused = await schedule([bluesky._id, x._id], { text }).catch(
      (error) => error
    );
    expect(refused.accounts).toEqual({
      [x._id]: ["X takes 280 characters. This caption has 290."],
    });
    const long = await upload(mp4Of(150), "video/mp4");
    await expect(
      schedule([x._id], { mediaId: long._id, text: "Hi" })
    ).rejects.toThrow("will not take");
    await schedule([bluesky._id], { mediaId: long._id, text: "Hi" });
    expect(await social.posts.countDocuments()).toBe(1);
  }
);

socialTest("a time that passed or is far away is refused", async (bench) => {
  const { clock, linkBluesky, linkByPage, schedule } = bench;
  const account = await linkBluesky();
  const at = (ms: number) => ({ dueAt: new Date(clock.at + ms) });
  await expect(schedule([account._id], at(-HOUR))).rejects.toThrow("passed");
  await expect(schedule([account._id], at(400 * DAY))).rejects.toThrow("year");
  await schedule([account._id], at(0));
  // This network's login ends for good after 60 days.
  const linkedin = await linkByPage("linkedin");
  await schedule([linkedin._id], at(50 * DAY));
  await expect(schedule([linkedin._id], at(70 * DAY))).rejects.toThrow(
    "will not take"
  );
});

socialTest(
  "nobody reaches the accounts, posts or files of others",
  async (bench) => {
    const { linkBluesky, schedule, social, upload } = bench;
    const account = await linkBluesky();
    const file = await upload(pngOf(10, 10));
    const id = await schedule([account._id], { mediaId: file._id });
    const bob = "user-bob";
    const own = await linkBluesky(bob);
    await expect(schedule([account._id], { userId: bob })).rejects.toThrow(
      "not linked"
    );
    await expect(
      schedule([own._id], { mediaId: file._id, userId: bob })
    ).rejects.toThrow("no longer here");
    await expect(readPost(social, bob, id)).rejects.toThrow("not here");
    await expect(cancelPost(social, bob, id)).rejects.toThrow("not here");
    await expect(unlinkAccount(social, bob, account._id)).rejects.toThrow();
    const all = { from: new Date(0), to: new Date(bench.clock.at + DAY) };
    expect(await listPosts(social, bob, all)).toEqual([]);
    expect(await listPosts(social, ANN, all)).toHaveLength(1);
  }
);

socialTest("an edit changes words, accounts and time", async (bench) => {
  const { clock, linkBluesky, linkByPage, networks, schedule, social } = bench;
  const bluesky = await linkBluesky();
  const mastodon = await linkByPage("mastodon");
  const id = await schedule([bluesky._id]);
  const input = inputOf(bench, mastodon._id, "Better words");
  await editPost(social, ANN, id, 1, input);
  await expect(editPost(social, ANN, id, 1, input)).rejects.toThrow("changed");
  expect(await readPost(social, ANN, id)).toMatchObject({
    targets: [{ network: "mastodon", status: "scheduled" }],
    text: "Better words",
    version: 2,
  });
  clock.at += 30 * MINUTE;
  expect(await bench.sendDue()).toBe(0);
  clock.at += 30 * MINUTE;
  expect(await bench.sendDue()).toBe(1);
  expect(networks.posts.map((post) => post.text)).toEqual(["Better words"]);
});

socialTest("cancel stops one account or all of them", async (bench) => {
  const { clock, linkBluesky, linkByPage, networks, schedule, social } = bench;
  const [one, two] = [await linkBluesky(), await linkByPage("mastodon")];
  const first = await schedule([one._id, two._id]);
  const second = await schedule([one._id, two._id]);
  await cancelPost(social, ANN, first, one._id);
  await cancelPost(social, ANN, second);
  await expect(cancelPost(social, ANN, second)).rejects.toThrow("on its way");
  clock.at += HOUR / 2;
  await bench.sendDue();
  expect(networks.posts.map((post) => post.network)).toEqual(["mastodon"]);
  // A cancelled post can be scheduled again by editing it.
  const { version } = await readPost(social, ANN, second);
  await editPost(social, ANN, second, version, inputOf(bench, one._id));
  expect((await bench.readTarget(second)).status).toBe("scheduled");
});

socialTest(
  "unlinking stops what waits and forgets the login",
  async (bench) => {
    const { clock, linkBluesky, networks, readTarget, schedule, social } =
      bench;
    const account = await linkBluesky();
    const id = await schedule([account._id]);
    await unlinkAccount(social, ANN, account._id);
    expect(await social.accounts.countDocuments()).toBe(0);
    expect(networks.sent("/xrpc/com.atproto.server.deleteSession")).toBe(1);
    expect(await readTarget(id)).toMatchObject({
      error: "You unlinked this account.",
      status: "cancelled",
    });
    clock.at += HOUR / 2;
    expect(await bench.sendDue()).toBe(0);
    const input = { accountId: account._id, checked: true };
    await expect(retryTarget(social, ANN, id, input)).rejects.toThrow();
  }
);

socialTest("fifty posts a day, then it stops", async (bench) => {
  const { linkBluesky, schedule, social } = bench;
  const account = await linkBluesky();
  for (let count = 0; count < 50; count += 1) {
    await schedule([account._id]);
  }
  await expect(schedule([account._id])).rejects.toThrow("one day");
  expect(await social.posts.countDocuments()).toBe(50);
});

socialTest("a file stays while a post needs it, then goes", async (bench) => {
  const { clock, linkBluesky, schedule, social, upload } = bench;
  const account = await linkBluesky();
  const used = await upload(pngOf(10, 10));
  await upload(pngOf(20, 20));
  await schedule([account._id], {
    dueAt: new Date(clock.at + 3 * DAY),
    mediaId: used._id,
  });
  clock.at += 2 * DAY;
  await cleanMedia(social);
  expect(await social.media.distinct("_id")).toEqual([used._id]);
  expect(await social.chunks.distinct("mediaId")).toEqual([used._id]);
  clock.at += DAY;
  await bench.sendDue();
  clock.at += 9 * DAY;
  await cleanMedia(social);
  expect(await social.media.countDocuments()).toBe(0);
  expect(await social.chunks.countDocuments()).toBe(0);
});
