import { streamMedia } from "../../social/media.js";
import { SocialProblem } from "../../social/problem.js";
import type { Social } from "../../social/store.js";

const RANGE = /^bytes=(\d*)-(\d*)$/;

/** The stretch of a file that a player asks for, or null when it is wrong. */
export function readFileRange(header: string, bytes: number) {
  const [, first = "", last = ""] = RANGE.exec(header) ?? [];
  if (!(first || last)) {
    return null;
  }
  const start = first ? Number(first) : Math.max(0, bytes - Number(last));
  const end = first && last ? Math.min(Number(last) + 1, bytes) : bytes;
  return start < end ? { end, start } : null;
}

/** A picture or video of a post, for its owner only. */
export async function sendMedia(
  social: Social,
  userId: string,
  id: string,
  asked: string | undefined
): Promise<Response> {
  const doc = await social.media.findOne({ _id: id, ready: true, userId });
  if (!doc) {
    throw new SocialProblem(404, "This file is no longer here.");
  }
  const range = asked
    ? readFileRange(asked, doc.bytes)
    : { end: doc.bytes, start: 0 };
  if (!range) {
    return new Response(null, {
      headers: { "Content-Range": `bytes */${doc.bytes}` },
      status: 416,
    });
  }
  const { end, start } = range;
  return new Response(streamMedia(social, doc, start, end), {
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "Content-Length": String(end - start),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Type": doc.type,
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      ...(asked
        ? { "Content-Range": `bytes ${start}-${end - 1}/${doc.bytes}` }
        : {}),
    },
    status: asked ? 206 : 200,
  });
}
