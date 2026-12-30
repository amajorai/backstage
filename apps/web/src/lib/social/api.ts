import { env } from "@backstage/env/web";
import type { Network } from "@backstage/social/networks";
import type { PostBody, SocialMedia, SocialPost } from "./types";

const BASE = `${env.NEXT_PUBLIC_SERVER_URL}/api/social`;
const PATIENCE = 30_000;
const PART_PATIENCE = 120_000;
const PART_TRIES = 3;
const DAY = 24 * 3_600_000;
/** The account server lists at most 100 days at once. */
const SPAN = 99 * DAY;

/** An answer that says no, in words for the person on the page. */
export class SocialError extends Error {
  readonly accounts: Record<string, string[]>;
  readonly status: number;

  constructor(
    message: string,
    status: number,
    accounts: Record<string, string[]> = {}
  ) {
    super(message);
    this.accounts = accounts;
    this.status = status;
  }
}

/** What to tell the person about any error of these calls. */
export function errorWords(error: unknown): string {
  return error instanceof SocialError
    ? error.message
    : "We could not reach Backstage. Check your connection and try again.";
}

async function ask<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    cache: "no-store",
    credentials: "include",
    signal: AbortSignal.timeout(PATIENCE),
    ...init,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new SocialError(
      typeof body?.error === "string"
        ? body.error
        : "Something went wrong. Try again in a little while.",
      response.status,
      body?.accounts
    );
  }
  return body as T;
}

function send<T>(path: string, body: unknown): Promise<T> {
  return ask<T>(path, {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
}

/** All posts between two moments, however far they are apart. */
export async function fetchPosts(from: Date, to: Date): Promise<SocialPost[]> {
  const spans: [number, number][] = [];
  for (let at = from.getTime(); at < to.getTime(); at += SPAN) {
    spans.push([at, Math.min(at + SPAN, to.getTime())]);
  }
  const answers = await Promise.all(
    spans.map(([start, end]) => {
      const query = new URLSearchParams({
        from: new Date(start).toISOString(),
        to: new Date(end).toISOString(),
      });
      return ask<{ posts: SocialPost[] }>(`/posts?${query}`);
    })
  );
  return answers.flatMap((answer) => answer.posts);
}

export const fetchPost = (id: string) => ask<SocialPost>(`/posts/${id}`);

export const createPost = (id: string, body: PostBody) =>
  send("/posts", { ...body, id });

export const editPost = (id: string, version: number, body: PostBody) =>
  send(`/posts/${id}`, { ...body, version });

export const cancelPost = (id: string) => send(`/posts/${id}/cancel`, {});

/** `checked` says the person looked and the first one is not public. */
export const retryTarget = (id: string, accountId: string, checked: boolean) =>
  send(`/posts/${id}/retry`, { accountId, checked });

export const confirmTarget = (id: string, accountId: string) =>
  send(`/posts/${id}/confirm`, { accountId });

export const linkBluesky = (handle: string, password: string) =>
  send("/accounts/bluesky", { handle, password });

export const startLink = (network: Network, server: string) =>
  send<{ url: string }>(`/accounts/${network}/start`, { server });

export const unlinkAccount = (id: string) => send(`/accounts/${id}/unlink`, {});

export const mediaUrl = (id: string) => `${BASE}/media/${id}`;

/** Whether the account server says it has no such file. No answer is no yes. */
export async function isMediaGone(id: string): Promise<boolean> {
  try {
    const response = await fetch(mediaUrl(id), {
      cache: "no-store",
      credentials: "include",
      headers: { Range: "bytes=0-0" },
      signal: AbortSignal.timeout(PATIENCE),
    });
    await response.body?.cancel();
    return response.status === 404;
  } catch {
    return false;
  }
}

/** One part of a file. A broken connection gets it sent again. */
async function sendPart(path: string, data: Blob, signal: AbortSignal) {
  for (let tries = 1; ; tries += 1) {
    try {
      await ask(path, {
        body: data,
        headers: { "Content-Type": "application/octet-stream" },
        method: "POST",
        signal: AbortSignal.any([signal, AbortSignal.timeout(PART_PATIENCE)]),
      });
      return;
    } catch (error) {
      const again = !(error instanceof SocialError) || error.status >= 500;
      if (signal.aborted || !again || tries === PART_TRIES) {
        throw error;
      }
    }
  }
}

/** Uploads a picture or a video in parts. `onProgress` goes from 0 to 1. */
export async function uploadMedia(
  file: File,
  signal: AbortSignal,
  onProgress: (done: number) => void
): Promise<SocialMedia> {
  const { id, partBytes, parts } = await send<{
    id: string;
    partBytes: number;
    parts: number;
  }>("/media", {
    bytes: file.size,
    name: file.name.slice(0, 200),
    type: file.type,
  });
  for (let part = 0; part < parts; part += 1) {
    const at = part * partBytes;
    await sendPart(
      `/media/${id}/parts/${part}`,
      file.slice(at, at + partBytes),
      signal
    );
    onProgress((part + 1) / parts);
  }
  return await send<SocialMedia>(`/media/${id}/finish`, {});
}
