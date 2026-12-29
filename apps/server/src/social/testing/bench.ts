import { test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { finishLink, linkWithPassword, startLink } from "../accounts";
import { readSocialConfig } from "../config";
import { finishMedia, PART_BYTES, putPart, startMedia } from "../media";
import { createPost, type PostInput } from "../posts";
import { claimNext, deliver, recoverLost } from "../scheduler";
import { openSocial, prepareSocial, type Social } from "../store";
import { FAKE_PASSWORD, startFakeNetworks } from "./fake-networks";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const ANN = "user-ann";
export const SITE = "https://backstage.test";

const TIMEOUT = 20_000;

/** The start of a PNG, as much as is read of it, with more bytes after it. */
export function pngOf(width: number, height: number, bytes = 200): Buffer {
  const file = Buffer.alloc(bytes);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file;
}

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

/** An MP4 with everything but the picture and sound themselves. */
export function mp4Of(
  seconds: number,
  { brand = "isom", height = 1080, turned = false, width = 1920 } = {}
): Buffer {
  const movie = Buffer.alloc(100);
  movie.writeUInt32BE(1000, 12);
  movie.writeUInt32BE(seconds * 1000, 16);
  const track = Buffer.alloc(84);
  track.writeInt32BE(turned ? 0 : 65_536, 40);
  track.writeUInt32BE(width * 65_536, 76);
  track.writeUInt32BE(height * 65_536, 80);
  return Buffer.concat([
    box("ftyp", Buffer.from(`${brand}\0\0\0\0`, "latin1")),
    box("mdat", Buffer.alloc(500)),
    box("moov", box("mvhd", movie), box("trak", box("tkhd", track))),
  ]);
}

async function uploadFile(
  social: Social,
  userId: string,
  file: Buffer,
  type = "image/png"
) {
  const { id, parts } = await startMedia(social, userId, {
    bytes: file.length,
    name: "file",
    type,
  });
  for (let part = 0; part < parts; part += 1) {
    const at = part * PART_BYTES;
    await putPart(social, userId, id, part, file.subarray(at, at + PART_BYTES));
  }
  return await finishMedia(social, userId, id);
}

async function openBench(uri: string) {
  const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongo.db(`social_${randomUUID().replaceAll("-", "")}`);
  const clock = { at: Date.now() };
  const now = () => new Date(clock.at);
  const networks = await startFakeNetworks(now);
  const config = readSocialConfig({
    CORS_ORIGIN: SITE,
    SOCIAL_BLUESKY_SERVICE: networks.origin,
    SOCIAL_LINKEDIN_CLIENT_ID: "linkedin-id",
    SOCIAL_LINKEDIN_CLIENT_SECRET: "linkedin-secret",
    SOCIAL_MASTODON_SERVERS: networks.origin,
    SOCIAL_TOKEN_KEY: randomBytes(32).toString("base64"),
    SOCIAL_X_CLIENT_ID: "x-id",
    SOCIAL_X_CLIENT_SECRET: "x-secret",
  });
  if (!config) {
    throw new Error("The settings of the test are not complete.");
  }
  const social = openSocial(db, config, { fetch: networks.fetch, now });
  await prepareSocial(social);

  const newest = async (userId: string) => {
    const [account] = await social.accounts
      .find({ userId })
      .sort({ $natural: -1 })
      .limit(1)
      .toArray();
    if (!account) {
      throw new Error("No account was linked.");
    }
    return account;
  };

  return {
    clock,
    close: async () => {
      networks.close();
      await db.dropDatabase();
      await mongo.close();
    },
    db,
    linkBluesky: async (userId = ANN) => {
      await linkWithPassword(social, userId, {
        handle: "ann.bsky.social",
        password: FAKE_PASSWORD,
      });
      return await newest(userId);
    },
    /** Links by signing in on the network's page, as a person would. */
    linkByPage: async (
      network: "linkedin" | "mastodon" | "x",
      userId = ANN
    ) => {
      const server = network === "mastodon" ? networks.origin : "";
      const page = await startLink(social, userId, network, server);
      const state = new URL(page).searchParams.get("state") ?? "";
      await finishLink(social, userId, network, { code: "code", state });
      return await newest(userId);
    },
    networks,
    /** The first target of a post, as it is in the database. */
    readTarget: async (id: string, index = 0) => {
      const post = await social.posts.findOne({ _id: id });
      const target = post?.targets[index];
      if (!(post && target)) {
        throw new Error("This post is not here.");
      }
      return { ...target, version: post.version };
    },
    /** Schedules a post, in ten minutes when nothing else is said. */
    schedule: async (
      accountIds: string[],
      {
        text = "Hello",
        userId = ANN,
        ...input
      }: Partial<PostInput> & {
        userId?: string;
      } = {}
    ) => {
      const id = randomUUID();
      await createPost(social, userId, id, {
        alt: "",
        dueAt: new Date(clock.at + 10 * MINUTE),
        mediaId: null,
        targets: accountIds.map((accountId) => ({ accountId, text })),
        text,
        ...input,
      });
      return id;
    },
    /** One look of a server: what is due goes out, one after the other. */
    sendDue: async () => {
      await recoverLost(social);
      let sent = 0;
      for (;;) {
        const job = await claimNext(social);
        if (!job) {
          return sent;
        }
        await deliver(social, job);
        sent += 1;
      }
    },
    social,
    upload: (file: Buffer, type?: string, userId = ANN) =>
      uploadFile(social, userId, file, type),
  };
}

export type Bench = Awaited<ReturnType<typeof openBench>>;

/** A test with its own database, clock and networks. Needs a real MongoDB. */
export function socialTest(name: string, run: (bench: Bench) => Promise<void>) {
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

/** Waits for something that happens on another connection. */
export async function until(ready: () => boolean | Promise<boolean>) {
  for (let look = 0; look < 500; look += 1) {
    if (await ready()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("It did not happen in time.");
}
