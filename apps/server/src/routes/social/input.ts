import type { Context } from "hono";
import { z } from "zod";
import type { PostInput } from "../../social/posts.js";
import { SocialProblem } from "../../social/problem.js";

const TEXT_MAX = 10_000;
const MAX_ACCOUNTS = 20;
const MAX_RANGE = 100 * 24 * 3_600_000;

const id = z.uuid();
const one = z.object({ accountId: id });
const post = z.object({
  alt: z.string().max(TEXT_MAX),
  dueAt: z.iso.datetime(),
  mediaId: id.nullable(),
  targets: z
    .array(z.object({ accountId: id, text: z.string().max(TEXT_MAX) }))
    .max(MAX_ACCOUNTS),
  text: z.string().max(TEXT_MAX),
});
const range = z.object({ from: z.iso.datetime(), to: z.iso.datetime() });

/** What each request has to look like. */
export const bodies = {
  bluesky: z.object({
    handle: z.string().min(1).max(253),
    password: z.string().min(1).max(100),
  }),
  cancel: z.object({ accountId: id.optional() }),
  confirm: one,
  create: post.extend({ id }),
  edit: post.extend({ version: z.int().positive() }),
  media: z.object({
    bytes: z.int().positive(),
    name: z.string().min(1).max(200),
    type: z.string().max(100),
  }),
  retry: one.extend({ checked: z.boolean() }),
  start: z.object({ server: z.string().max(300) }),
};

export async function readBody<T>(
  c: Context,
  schema: z.ZodType<T>
): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    throw new SocialProblem(400, "Something in this form is missing or wrong.");
  }
  return parsed.data;
}

export function readRange(c: Context): { from: Date; to: Date } {
  const parsed = range.safeParse(c.req.query());
  if (!parsed.success) {
    throw new SocialProblem(400, "Choose a time span.");
  }
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  if (to.getTime() - from.getTime() > MAX_RANGE) {
    throw new SocialProblem(400, "Choose a shorter time span.");
  }
  return { from, to };
}

export function postInput(body: z.infer<typeof post>): PostInput {
  return {
    alt: body.alt.trim(),
    dueAt: new Date(body.dueAt),
    mediaId: body.mediaId,
    targets: body.targets,
    text: body.text,
  };
}
