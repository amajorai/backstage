import { randomUUID } from "node:crypto";
import { MEDIA_MAX_BYTES } from "@backstage/social/networks";
import { readFileFacts } from "./media-facts.js";
import { SocialProblem } from "./problem.js";
import type { MediaDoc, Social, TargetStatus } from "./store.js";

/** One part of an upload. Small enough for every proxy on the way. */
export const PART_BYTES = 4 * 1024 * 1024;
const USER_BYTES = 500_000_000;
const DAY = 24 * 3_600_000;
const DONE_DAYS = 7;
const PROBLEM_DAYS = 30;
const CLEAN_AT_ONCE = 100;
const TYPES = ["image/jpeg", "image/png", "video/mp4"] as const;
const WAITING: TargetStatus[] = ["scheduled", "sending"];
const PROBLEMS: TargetStatus[] = ["failed", "unknown"];
const NOT_A_FILE =
  "Backstage could not read this file. Use a JPEG or PNG picture, or an MP4 video.";

function isType(value: string): value is MediaDoc["type"] {
  return TYPES.includes(value as MediaDoc["type"]);
}

/** What the site may know about a file. */
export function publicMedia(doc: MediaDoc) {
  return {
    bytes: doc.bytes,
    height: doc.height,
    id: doc._id,
    kind: doc.kind,
    name: doc.name,
    seconds: doc.seconds,
    width: doc.width,
  };
}

async function usedBytes(
  social: Social,
  filter: { userId?: string }
): Promise<number> {
  const [sum] = await social.media
    .aggregate<{ bytes: number }>([
      { $match: filter },
      { $group: { _id: null, bytes: { $sum: "$bytes" } } },
    ])
    .toArray();
  return sum?.bytes ?? 0;
}

/** Makes room for a picture or video. Its parts follow one by one. */
export async function startMedia(
  social: Social,
  userId: string,
  input: { bytes: number; name: string; type: string }
) {
  if (!isType(input.type)) {
    throw new SocialProblem(400, NOT_A_FILE);
  }
  if (input.bytes > MEDIA_MAX_BYTES) {
    throw new SocialProblem(413, "Use a file of 100 MB or less.");
  }
  if ((await usedBytes(social, { userId })) + input.bytes > USER_BYTES) {
    throw new SocialProblem(
      413,
      "Your waiting posts already hold 500 MB. Wait until some went out, or cancel one."
    );
  }
  if (
    (await usedBytes(social, {})) + input.bytes >
    social.config.storageBytes
  ) {
    throw new SocialProblem(
      413,
      "There is no room for more files right now. Try again later."
    );
  }
  const now = social.now();
  const doc: MediaDoc = {
    _id: randomUUID(),
    bytes: input.bytes,
    checkAt: new Date(now.getTime() + DAY),
    chunks: Math.ceil(input.bytes / PART_BYTES),
    createdAt: now,
    height: null,
    kind: input.type === "video/mp4" ? "video" : "image",
    name: input.name,
    ready: false,
    seconds: null,
    type: input.type,
    userId,
    width: null,
  };
  await social.media.insertOne(doc);
  return { id: doc._id, partBytes: PART_BYTES, parts: doc.chunks };
}

async function openUpload(social: Social, userId: string, id: string) {
  const doc = await social.media.findOne({ _id: id, userId });
  if (!doc) {
    throw new SocialProblem(404, "This upload is gone. Choose the file again.");
  }
  return doc;
}

/** Keeps one part. Sending the same part again changes nothing. */
export async function putPart(
  social: Social,
  userId: string,
  id: string,
  part: number,
  data: Uint8Array
) {
  const doc = await openUpload(social, userId, id);
  const last = part === doc.chunks - 1;
  const expected = last ? doc.bytes - part * PART_BYTES : PART_BYTES;
  if (doc.ready || part >= doc.chunks || data.byteLength !== expected) {
    throw new SocialProblem(400, "This part does not fit the file.");
  }
  await social.chunks.updateOne(
    { _id: `${id}:${part}` },
    { $set: { data: Buffer.from(data), mediaId: id } },
    { upsert: true }
  );
}

/** A reader over the parts that keeps the last one, so small reads are cheap. */
function readerOf(social: Social, doc: MediaDoc) {
  let held: { data: Buffer; part: number } | null = null;
  async function part(index: number): Promise<Buffer> {
    if (held?.part !== index) {
      const chunk = await social.chunks.findOne(
        { _id: `${doc._id}:${index}` },
        { promoteBuffers: true }
      );
      if (!chunk) {
        throw new SocialProblem(404, "This file is no longer here.");
      }
      held = { data: Buffer.from(chunk.data), part: index };
    }
    return held.data;
  }
  return async (start: number, length: number): Promise<Buffer> => {
    const end = Math.min(start + length, doc.bytes);
    const pieces: Buffer[] = [];
    for (let at = start; at < end; ) {
      const index = Math.floor(at / PART_BYTES);
      const offset = at - index * PART_BYTES;
      const data = await part(index);
      const piece = data.subarray(offset, offset + end - at);
      if (piece.length === 0) {
        break;
      }
      pieces.push(piece);
      at += piece.length;
    }
    return Buffer.concat(pieces);
  };
}

/** Checks that every part is here and reads what the file really is. */
export async function finishMedia(
  social: Social,
  userId: string,
  id: string
): Promise<MediaDoc> {
  const doc = await openUpload(social, userId, id);
  if (doc.ready) {
    return doc;
  }
  if ((await social.chunks.countDocuments({ mediaId: id })) !== doc.chunks) {
    throw new SocialProblem(409, "The upload is not complete. Try it again.");
  }
  const facts = await readFileFacts(readerOf(social, doc), doc.bytes).catch(
    (error) => {
      // A broken file can point outside itself.
      if (error instanceof RangeError) {
        return null;
      }
      throw error;
    }
  );
  if (!facts) {
    await dropMedia(social, doc);
    throw new SocialProblem(400, NOT_A_FILE);
  }
  await social.media.updateOne(
    { _id: id },
    { $set: { ...facts, ready: true } }
  );
  return { ...doc, ...facts, ready: true };
}

/** The whole file, for a network. */
export async function loadMedia(
  social: Social,
  doc: MediaDoc
): Promise<Uint8Array<ArrayBuffer>> {
  const read = readerOf(social, doc);
  const bytes = new Uint8Array(doc.bytes);
  for (let at = 0; at < doc.bytes; at += PART_BYTES) {
    bytes.set(await read(at, PART_BYTES), at);
  }
  return bytes;
}

/** A stretch of the file as a stream, for the preview on the site. */
export function streamMedia(
  social: Social,
  doc: MediaDoc,
  start: number,
  end: number
): ReadableStream<Uint8Array> {
  const read = readerOf(social, doc);
  let at = start;
  return new ReadableStream({
    pull: async (controller) => {
      const data = await read(at, Math.min(PART_BYTES, end - at));
      at += data.length;
      if (data.length > 0) {
        controller.enqueue(new Uint8Array(data));
      }
      if (at >= end || data.length === 0) {
        controller.close();
      }
    },
  });
}

async function dropMedia(social: Social, doc: MediaDoc) {
  const { deletedCount } = await social.media.deleteOne({
    _id: doc._id,
    checkAt: doc.checkAt,
  });
  if (deletedCount === 1) {
    await social.chunks.deleteMany({ mediaId: doc._id });
  }
}

/** Whether a post still needs the file, or its owner may want to try again. */
async function isNeeded(social: Social, doc: MediaDoc): Promise<boolean> {
  const now = social.now().getTime();
  const needed = await social.posts.findOne({
    mediaId: doc._id,
    $or: [
      { "targets.status": { $in: WAITING } },
      {
        "targets.status": { $in: PROBLEMS },
        updatedAt: { $gt: new Date(now - PROBLEM_DAYS * DAY) },
      },
      { updatedAt: { $gt: new Date(now - DONE_DAYS * DAY) } },
    ],
  });
  return needed !== null;
}

/** Removes files that no post needs any more. */
export async function cleanMedia(social: Social) {
  const now = social.now();
  const due = await social.media
    .find({ checkAt: { $lte: now } })
    .limit(CLEAN_AT_ONCE)
    .toArray();
  for (const doc of due) {
    if (await isNeeded(social, doc)) {
      await social.media.updateOne(
        { _id: doc._id, checkAt: doc.checkAt },
        { $set: { checkAt: new Date(now.getTime() + DAY) } }
      );
    } else {
      await dropMedia(social, doc);
    }
  }
}

/** The file of a post, kept for at least another day while it is used. */
export async function holdMedia(
  social: Social,
  userId: string,
  id: string
): Promise<MediaDoc> {
  const doc = await social.media.findOneAndUpdate(
    { _id: id, ready: true, userId },
    { $set: { checkAt: new Date(social.now().getTime() + DAY) } },
    { returnDocument: "after" }
  );
  if (!doc) {
    throw new SocialProblem(
      404,
      "The picture or video is no longer here. Choose it again."
    );
  }
  return doc;
}
