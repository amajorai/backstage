// biome-ignore-all lint/suspicious/noMisplacedAssertion: socialTest runs its callback inside a test
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { PART_BYTES } from "../social/media";
import {
  ANN,
  type Bench,
  MINUTE,
  mp4Of,
  SITE,
  socialTest,
} from "../social/testing/bench";
import { FAKE_PASSWORD } from "../social/testing/fake-networks";
import { socialRouter } from "./social";

const NOWHERE = randomUUID();

/** An answer as the site reads it: whatever the JSON holds. */
const jsonOf = (answer: Response): Promise<any> => answer.json();

/** The router with a person who is named in a header. */
function open({ social }: Pick<Bench, "social">) {
  const router = socialRouter(social, (request) =>
    Promise.resolve(request.headers.get("x-user"))
  );
  const ask = async (
    path: string,
    body?: unknown,
    user: string | null = ANN
  ) => {
    const headers = new Headers(user ? { "x-user": user } : {});
    return await router.request(path, {
      headers,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), method: "POST" }),
    });
  };
  const sendPart = (path: string, bytes: Buffer) =>
    router.request(path, {
      body: new Uint8Array(bytes),
      headers: { "x-user": ANN },
      method: "POST",
    });
  return { ask, router, sendPart };
}

test("without settings the site learns that the feature is off", async () => {
  const router = socialRouter(null, () => Promise.resolve(null));
  const answer = await router.request("/");
  expect(await answer.json()).toEqual({ enabled: false });
  expect((await router.request("/posts")).status).toBe(404);
});

socialTest("nothing answers without a signed-in person", async (bench) => {
  const { ask } = open(bench);
  for (const path of [
    "/",
    "/posts",
    `/posts/${NOWHERE}`,
    `/media/${NOWHERE}`,
  ]) {
    expect((await ask(path, undefined, null)).status).toBe(401);
  }
  expect((await ask("/accounts/x/start", { server: "" }, null)).status).toBe(
    401
  );
});

socialTest("link, schedule, read, cancel, all over the web", async (bench) => {
  const { ask } = open(bench);
  const linked = await ask("/accounts/bluesky", {
    handle: "@ann.bsky.social",
    password: FAKE_PASSWORD,
  });
  expect(linked.status).toBe(200);
  const home = await jsonOf(await ask("/"));
  expect(home).toMatchObject({
    accounts: [{ name: "@ann.bsky.social", network: "bluesky", status: "ok" }],
    enabled: true,
    networks: ["bluesky", "mastodon", "x", "linkedin"],
  });
  const accountId = home.accounts[0].id;
  const id = randomUUID();
  const dueAt = new Date(bench.clock.at + 10 * MINUTE).toISOString();
  const post = {
    alt: "",
    dueAt,
    id,
    mediaId: null,
    targets: [{ accountId, text: "Hello" }],
    text: "Hello",
  };
  const tooLong = await ask("/posts", {
    ...post,
    targets: [{ accountId, text: "a".repeat(301) }],
  });
  expect(tooLong.status).toBe(400);
  expect((await jsonOf(tooLong)).accounts[accountId]).toHaveLength(1);
  expect((await ask("/posts", post)).status).toBe(200);
  const query = new URLSearchParams({
    from: new Date(bench.clock.at).toISOString(),
    to: new Date(bench.clock.at + 60 * MINUTE).toISOString(),
  });
  const list = await jsonOf(await ask(`/posts?${query}`));
  expect(list.posts).toHaveLength(1);
  expect(list.posts[0]).toMatchObject({
    dueAt,
    id,
    media: null,
    targets: [{ accountId, status: "scheduled" }],
    version: 1,
  });
  expect(JSON.stringify(list)).not.toContain("claimId");
  expect((await ask(`/posts/${id}/cancel`, {})).status).toBe(200);
  const after = await jsonOf(await ask(`/posts/${id}`));
  expect(after.targets[0].status).toBe("cancelled");
  expect((await ask(`/accounts/${accountId}/unlink`, {})).status).toBe(200);
  expect((await jsonOf(await ask("/"))).accounts).toEqual([]);
});

socialTest("a wrong form gets words, not a crash", async (bench) => {
  const { ask } = open(bench);
  for (const [path, body] of [
    ["/posts", { text: 5 }],
    ["/posts", null],
    ["/accounts/bluesky", {}],
    ["/media", { bytes: -1, name: "a", type: "image/png" }],
  ] as const) {
    const answer = await ask(path, body);
    expect(answer.status).toBe(400);
    expect(typeof (await jsonOf(answer)).error).toBe("string");
  }
  expect((await ask("/posts")).status).toBe(400);
  expect((await ask("/accounts/myspace/start", { server: "" })).status).toBe(
    404
  );
});

socialTest(
  "the way back from a network ends on the accounts page",
  async (bench) => {
    const { ask } = open(bench);
    const start = await ask("/accounts/x/start", { server: "" });
    const { url } = await jsonOf(start);
    const state = new URL(url).searchParams.get("state") ?? "";
    const back = async (
      query: Record<string, string>,
      user?: string | null
    ) => {
      const answer = await ask(
        `/callback/x?${new URLSearchParams(query)}`,
        undefined,
        user
      );
      expect(answer.status).toBe(302);
      return answer.headers.get("location");
    };
    const failed = `${SITE}/social/accounts?failed=x`;
    expect(await back({ error: "access_denied", state })).toBe(failed);
    expect(await back({ code: "code", state }, "user-bob")).toBe(
      `${failed}&why=old`
    );
    expect(await back({ code: "code", state }, null)).toBe(failed);
    expect(await back({ code: "code", state })).toBe(
      `${SITE}/social/accounts?linked=x`
    );
    expect(await back({ code: "code", state })).toBe(`${failed}&why=old`);
  }
);

socialTest(
  "a person with the most accounts learns that on the way back",
  async (bench) => {
    const { ask } = open(bench);
    const { accounts } = bench.social;
    await ask("/accounts/bluesky", {
      handle: "@ann.bsky.social",
      password: FAKE_PASSWORD,
    });
    const one = await accounts.findOne({ userId: ANN });
    if (!one) {
      throw new Error("The first account was not linked.");
    }
    await accounts.insertMany(
      Array.from({ length: 19 }, (_, index) => ({
        ...one,
        _id: randomUUID(),
        externalId: `other-${index}`,
      }))
    );
    const start = await ask("/accounts/x/start", { server: "" });
    const { url } = await jsonOf(start);
    const state = new URL(url).searchParams.get("state") ?? "";
    const answer = await ask(
      `/callback/x?${new URLSearchParams({ code: "code", state })}`
    );
    expect(answer.headers.get("location")).toBe(
      `${SITE}/social/accounts?failed=x&why=full`
    );
    expect(await accounts.countDocuments({ userId: ANN })).toBe(20);
  }
);

socialTest(
  "a file goes up in parts and plays back in stretches",
  async (bench) => {
    const { ask, router, sendPart } = open(bench);
    const file = Buffer.concat([mp4Of(12), Buffer.alloc(PART_BYTES, 7)]);
    // The filler has to be a box of its own to be a whole MP4.
    const filler = file.subarray(mp4Of(12).length);
    filler.writeUInt32BE(filler.length, 0);
    filler.write("free", 4, "latin1");
    const started = await ask("/media", {
      bytes: file.length,
      name: "clip.mp4",
      type: "video/mp4",
    });
    const { id, partBytes, parts } = await jsonOf(started);
    expect(parts).toBe(2);
    const part = (index: number) =>
      file.subarray(index * partBytes, (index + 1) * partBytes);
    expect((await sendPart(`/media/${id}/parts/1`, part(0))).status).toBe(400);
    expect((await sendPart(`/media/${id}/parts/0`, part(0))).status).toBe(200);
    expect((await ask(`/media/${id}/finish`, {})).status).toBe(409);
    expect((await sendPart(`/media/${id}/parts/1`, part(1))).status).toBe(200);
    expect((await sendPart(`/media/${id}/parts/1`, part(1))).status).toBe(200);
    const done = await ask(`/media/${id}/finish`, {});
    expect(await done.json()).toMatchObject({ kind: "video", seconds: 12 });

    const whole = await ask(`/media/${id}`);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await whole.arrayBuffer()).equals(file)).toBe(true);
    const at = PART_BYTES - 10;
    const stretch = await router.request(`/media/${id}`, {
      headers: { range: `bytes=${at}-${at + 19}`, "x-user": ANN },
    });
    expect(stretch.status).toBe(206);
    expect(
      Buffer.from(await stretch.arrayBuffer()).equals(
        file.subarray(at, at + 20)
      )
    ).toBe(true);
    expect((await ask(`/media/${id}`, undefined, "user-bob")).status).toBe(404);
  }
);

socialTest("a file that lies about itself is refused", async (bench) => {
  const { ask, sendPart } = open(bench);
  const page = Buffer.from("<script>alert('a page, not a picture')</script>");
  const started = await ask("/media", {
    bytes: page.length,
    name: "a.png",
    type: "image/png",
  });
  const { id } = await jsonOf(started);
  await sendPart(`/media/${id}/parts/0`, page);
  expect((await ask(`/media/${id}/finish`, {})).status).toBe(400);
  expect((await ask(`/media/${id}`)).status).toBe(404);
  const wrong = { bytes: 10, name: "a.svg", type: "image/svg+xml" };
  expect((await ask("/media", wrong)).status).toBe(400);
  const big = { bytes: 100_000_001, name: "a.png", type: "image/png" };
  expect((await ask("/media", big)).status).toBe(413);
});
