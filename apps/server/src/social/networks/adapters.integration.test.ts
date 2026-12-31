// biome-ignore-all lint/suspicious/noMisplacedAssertion: socialTest runs its callback inside a test
import { expect, test } from "bun:test";
import type { Network } from "@backstage/social/networks";
import { type Bench, MINUTE, mp4Of, pngOf, socialTest } from "../testing/bench";
import { findFacets, makeRecordKey } from "./bluesky";
import { escapeCommentary } from "./linkedin";

const RECORD_KEY = /^[234567abcdefghij][2-7a-z]{12}$/;
const TEXT =
  "New (big) video for @friend.bsky.social https://example.com #stage";

/** Sends one post with a file to one network and returns what it made. */
async function sendWithFile(
  bench: Bench,
  accountId: string,
  file: { bytes: Buffer; type: string }
) {
  const media = await bench.upload(file.bytes, file.type);
  const id = await bench.schedule([accountId], {
    alt: "A red curtain",
    mediaId: media._id,
    text: TEXT,
  });
  bench.clock.at += 10 * MINUTE;
  await bench.sendDue();
  const target = await bench.readTarget(id);
  expect(target.error).toBeNull();
  expect(target.status).toBe("posted");
  return { link: target.link, post: bench.networks.posts.at(-1) };
}

const PNG = { bytes: pngOf(1200, 800), type: "image/png" };
const MP4 = { bytes: mp4Of(30), type: "video/mp4" };

socialTest("Bluesky gets the picture and the marked words", async (bench) => {
  const { _id } = await bench.linkBluesky();
  const { post } = await sendWithFile(bench, _id, PNG);
  expect(post?.body).toMatchObject({
    embed: {
      $type: "app.bsky.embed.images",
      images: [
        { alt: "A red curtain", aspectRatio: { height: 800, width: 1200 } },
      ],
    },
  });
  expect((post?.body.facets as unknown[]).length).toBe(3);
  const upload = bench.networks.calls.find((call) =>
    call.path.endsWith("uploadBlob")
  );
  expect(upload?.body.equals(PNG.bytes)).toBe(true);
  expect(upload?.headers["content-type"]).toBe("image/png");
});

socialTest(
  "Mastodon waits until its server prepared the video",
  async (bench) => {
    const { _id } = await bench.linkByPage("mastodon");
    const { networks } = bench;
    networks.trouble("/api/v2/media", { body: { id: "file-1" }, status: 202 });
    networks.trouble("/api/v1/media/file-1", { status: 206 }, { status: 200 });
    const { link, post } = await sendWithFile(bench, _id, MP4);
    expect(networks.sent("/api/v1/media/file-1")).toBe(2);
    expect(post?.body.media_ids).toEqual(["file-1"]);
    expect(link).toBe("https://mastodon.example/@ann/1");
  }
);

socialTest("X gets the file in parts, then the post", async (bench) => {
  const { _id } = await bench.linkByPage("x");
  const { link, post } = await sendWithFile(bench, _id, MP4);
  expect(post?.body).toEqual({ media: { media_ids: ["9"] }, text: TEXT });
  expect(link).toBe("https://x.com/ann/status/77");
  const started = bench.networks.calls.find((call) =>
    call.path.endsWith("/initialize")
  );
  expect(JSON.parse(String(started?.body))).toEqual({
    media_category: "tweet_video",
    media_type: "video/mp4",
    total_bytes: MP4.bytes.length,
  });
  expect(bench.networks.sent("/2/media/metadata")).toBe(1);
});

socialTest("LinkedIn gets the picture and safe words", async (bench) => {
  const { _id } = await bench.linkByPage("linkedin");
  const { link, post } = await sendWithFile(bench, _id, PNG);
  expect(post?.body).toMatchObject({
    author: "urn:li:person:li-ann",
    commentary: escapeCommentary(TEXT),
    content: { media: { altText: "A red curtain", id: "urn:li:image:1" } },
    lifecycleState: "PUBLISHED",
    visibility: "PUBLIC",
  });
  expect(link).toBe("https://www.linkedin.com/feed/update/urn:li:share:5/");
});

socialTest("a login only goes to the network it is for", async (bench) => {
  const { linkBluesky, linkByPage, networks, schedule } = bench;
  const accounts = [
    await linkBluesky(),
    await linkByPage("mastodon"),
    await linkByPage("x"),
    await linkByPage("linkedin"),
  ];
  await schedule(accounts.map((account) => account._id));
  bench.clock.at += 10 * MINUTE;
  expect(await bench.sendDue()).toBe(4);
  const made = networks.posts.map((post) => post.network);
  const all: Network[] = ["bluesky", "linkedin", "mastodon", "x"];
  expect(made.sort()).toEqual(all);
  const seen = new Map<string, Set<string>>();
  for (const { headers, host } of networks.calls) {
    const token = headers.authorization;
    if (token) {
      seen.set(token, (seen.get(token) ?? new Set()).add(host));
    }
  }
  for (const hosts of seen.values()) {
    expect(hosts.size).toBe(1);
  }
});

test("links, tags and names are marked by their bytes", async () => {
  const text = "Café 🎭 https://example.com #new #1 @ann.example";
  const facets = await findFacets(text, () => Promise.resolve("did:plc:ann"));
  const bytes = Buffer.from(text);
  const marked = facets.map(({ index }) =>
    bytes.subarray(index.byteStart, index.byteEnd).toString()
  );
  expect(marked).toEqual(["https://example.com", "#new", "@ann.example"]);
});

test("a name that nobody has stays plain text", async () => {
  expect(
    await findFacets("Hi @nobody.example", () => Promise.resolve(null))
  ).toEqual([]);
});

test("record keys have the form Bluesky asks for and sort by time", () => {
  const now = new Date(1_800_000_000_000);
  const first = makeRecordKey(now, 0);
  const last = makeRecordKey(now, 0.999_999_9);
  const next = makeRecordKey(new Date(1_800_000_000_001), 0);
  expect(first).toMatch(RECORD_KEY);
  expect([next, last, first].sort()).toEqual([first, last, next]);
});

test("posts written in the same millisecond get keys of their own", () => {
  const now = new Date(1_800_000_000_000);
  const keys = Array.from({ length: 5000 }, (_, index) =>
    makeRecordKey(now, index / 5000)
  );
  expect(new Set(keys).size).toBe(5000);
});

test("LinkedIn markup in a caption stays text", () => {
  expect(escapeCommentary("a_b (c) @d #e")).toBe("a\\_b \\(c\\) \\@d #e");
});
