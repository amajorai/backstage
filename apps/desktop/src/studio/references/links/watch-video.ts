// Lets Gemini watch one public YouTube video, with the user's own key, and
// gives back what it found as a `ReferenceMeasurement`. Google fetches the
// video from YouTube itself: only its link and our questions are sent.
//
// An error is one of two things. `WatchLaterError`: nothing is wrong with
// the video, it waits. Any other: this video cannot be watched, and the
// message says why in words for the user. No error carries Google's own
// text or the key.

import { connectProvider } from "@/lib/ai-providers/sdk";
import { isPlainObject, readObject } from "@/lib/presets/sanitize-fields";
import { loadAiSettings } from "@/stores/use-ai-settings-store";
import { youtubeUrl } from "@/studio/references/links/parse-links";
import { readWatchAnswer } from "@/studio/references/links/read-answer";
import { mayWatchLinks } from "@/studio/references/links/watch-consent";
import {
  ANSWER_SCHEMA,
  MAX_WATCHED_MS,
  WATCH_PROMPT,
} from "@/studio/references/links/watch-questions";
import type { ReferenceMeasurement } from "@/studio/references/types";

const PROVIDER = "google";
/** Google's own name for its newest Flash, so it does not go out of date. */
const MODEL = "gemini-flash-latest";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** A short video can be looked at closer: more pictures a second. */
const CLOSE_LOOK_MS = 90 * 1000;
const CLOSE_FPS = 5;
const NEAR_LOOK_MS = 5 * MINUTE_MS;
const NEAR_FPS = 2;

/**
 * - `choice`: the user has not agreed, or took it back.
 * - `key`: there is no Gemini key, or Google refused it.
 * - `minute`, `day`: the limit of the key is reached.
 * - `offline`, `busy`: Google could not be reached, or cannot answer now.
 */
export type WaitReason =
  | "choice"
  | "key"
  | "minute"
  | "day"
  | "offline"
  | "busy";

/** The video waits. `waitMs` is when to try again, if Google said so. */
export class WatchLaterError extends Error {
  readonly reason: WaitReason;
  readonly waitMs: number | undefined;

  constructor(reason: WaitReason, waitMs?: number) {
    super(`Gemini has to wait: ${reason}`);
    this.name = "WatchLaterError";
    this.reason = reason;
    this.waitMs = waitMs;
  }
}

const CANNOT_OPEN =
  "Gemini could not open this video. It only watches public YouTube videos. Add the file instead.";
const TOO_LONG_FOR_GEMINI =
  "This video is too long for Gemini. Add the file instead.";
const REFUSED = "Gemini refused to watch this video. Add the file instead.";
const TOOK_TOO_LONG =
  "Gemini took too long to watch this video. Try again, or add the file.";
const CUT_OFF =
  "Gemini's answer was cut off. Try again, or add the file instead.";
const NO_ANSWER =
  "Gemini's answer could not be read. Try again, or add the file.";
const NO_MODEL =
  "Your Gemini key is not allowed to watch videos. Add the file instead.";

export interface WatchDeps {
  /** The address and key of Gemini, or null without a key. */
  connect: () => Promise<{ baseUrl: string; apiKey: string } | null>;
  /** Asked again right before anything is sent. */
  mayWatch: () => boolean;
  send: (url: string, init: RequestInit) => Promise<Response>;
}

interface Look {
  startOffset?: string;
  endOffset?: string;
  fps?: number;
}

/** How closely to look, by how long the video is. */
const lookOf = (durationMs: number | undefined): Look | null => {
  if (durationMs === undefined) {
    return null;
  }
  if (durationMs > MAX_WATCHED_MS) {
    return { startOffset: "0s", endOffset: `${MAX_WATCHED_MS / 1000}s` };
  }
  if (durationMs <= CLOSE_LOOK_MS) {
    return { fps: CLOSE_FPS };
  }
  return durationMs <= NEAR_LOOK_MS ? { fps: NEAR_FPS } : null;
};

const bodyFor = (videoId: string, look: Look | null): string =>
  JSON.stringify({
    contents: [
      {
        role: "user",
        parts: [
          {
            fileData: { fileUri: youtubeUrl(videoId) },
            ...(look ? { mediaProcessing: "STATIC", videoMetadata: look } : {}),
          },
          {
            text: look?.endOffset
              ? `${WATCH_PROMPT}\nYou get only the first ${MAX_WATCHED_MS / MINUTE_MS} minutes of a longer video. Describe that part as if it were the whole video.`
              : WATCH_PROMPT,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: ANSWER_SCHEMA,
    },
  });

/** What is used of Google's error answer: codes, never its text as such. */
interface GoogleRefusal {
  status: number;
  reasons: string[];
  /** Asked for by Google before the next try. */
  retryMs: number | undefined;
  perDay: boolean;
  tooLong: boolean;
  /** The key's project or country may not do this at all. */
  notAllowed: boolean;
}

const RETRY_DELAY = /^(\d+(?:\.\d+)?)s$/;
const PER_DAY = /perday/i;
const TOO_MANY_TOKENS = /token count|too long|exceeds the maximum/i;

const readRefusal = async (response: Response): Promise<GoogleRefusal> => {
  const body: unknown = await response.json().catch(() => null);
  const error = readObject(readObject(body).error);
  const details = (Array.isArray(error.details) ? error.details : []).filter(
    isPlainObject
  );
  const violations = details
    .flatMap(({ violations: list }) => (Array.isArray(list) ? list : []))
    .filter(isPlainObject);
  const delay = details
    .map(({ retryDelay }) =>
      typeof retryDelay === "string" ? RETRY_DELAY.exec(retryDelay)?.[1] : null
    )
    .find(Boolean);
  return {
    status: response.status,
    reasons: details.flatMap(({ reason }) =>
      typeof reason === "string" ? [reason] : []
    ),
    retryMs: delay ? Number(delay) * 1000 : undefined,
    perDay: violations.some(
      ({ quotaId }) => typeof quotaId === "string" && PER_DAY.test(quotaId)
    ),
    tooLong:
      typeof error.message === "string" && TOO_MANY_TOKENS.test(error.message),
    notAllowed: error.status === "FAILED_PRECONDITION",
  };
};

const KEY_REASONS = new Set([
  "API_KEY_INVALID",
  "API_KEY_SERVICE_BLOCKED",
  "API_KEY_HTTP_REFERRER_BLOCKED",
  "API_KEY_IP_ADDRESS_BLOCKED",
  "SERVICE_DISABLED",
  "CONSUMER_SUSPENDED",
  "CONSUMER_INVALID",
]);

const errorOf = (refusal: GoogleRefusal): Error => {
  const { status, reasons, perDay, retryMs } = refusal;
  if (status === 401 || reasons.some((reason) => KEY_REASONS.has(reason))) {
    return new WatchLaterError("key");
  }
  if (status === 429) {
    return perDay
      ? new WatchLaterError("day", HOUR_MS)
      : new WatchLaterError("minute", Math.max(MINUTE_MS, retryMs ?? 0));
  }
  if (status >= 500 || status === 408) {
    return new WatchLaterError("busy");
  }
  if (status === 404 || refusal.notAllowed) {
    return new Error(NO_MODEL);
  }
  return new Error(refusal.tooLong ? TOO_LONG_FOR_GEMINI : CANNOT_OPEN);
};

/** The error for a request that got no answer at all. */
const transportProblem = (error: unknown): Error => {
  const code = isPlainObject(error) && "code" in error ? error.code : null;
  switch (code) {
    case "timeout":
      return new Error(TOOK_TOO_LONG);
    case "busy":
      return new WatchLaterError("busy");
    default:
      return new WatchLaterError("offline");
  }
};

/** The JSON Gemini wrote, out of the envelope around it. */
const answerIn = (envelope: unknown): unknown => {
  const { candidates, promptFeedback } = readObject(envelope);
  const first = readObject(Array.isArray(candidates) ? candidates[0] : null);
  const { finishReason } = first;
  if (readObject(promptFeedback).blockReason) {
    throw new Error(REFUSED);
  }
  if (finishReason === "MAX_TOKENS") {
    throw new Error(CUT_OFF);
  }
  const { parts } = readObject(first.content);
  const text = (Array.isArray(parts) ? parts : [])
    .filter(isPlainObject)
    .filter(({ thought }) => thought !== true)
    .map((entry) => (typeof entry.text === "string" ? entry.text : ""))
    .join("");
  if (!text) {
    throw new Error(
      finishReason && finishReason !== "STOP" ? REFUSED : NO_ANSWER
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NO_ANSWER);
  }
};

export const createVideoWatcher =
  (deps: WatchDeps) =>
  async (
    video: { videoId: string; durationMs?: number },
    signal: AbortSignal
  ): Promise<ReferenceMeasurement> => {
    const ask = async (look: Look | null): Promise<Response> => {
      const connection = await deps.connect();
      if (!connection) {
        throw new WatchLaterError("key");
      }
      signal.throwIfAborted();
      // Last check, with nothing between it and the request.
      if (!deps.mayWatch()) {
        throw new WatchLaterError("choice");
      }
      try {
        return await deps.send(
          `${connection.baseUrl}/models/${MODEL}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": connection.apiKey,
            },
            body: bodyFor(video.videoId, look),
            signal,
          }
        );
      } catch (error) {
        signal.throwIfAborted();
        throw transportProblem(error);
      }
    };

    const look = lookOf(video.durationMs);
    let response = await ask(look);
    if (!response.ok) {
      const refusal = errorOf(await readRefusal(response));
      // Maybe it is only the closer look this model does not take. A long
      // video is not tried whole: that would cost far more than was meant.
      if (
        response.status !== 400 ||
        refusal instanceof WatchLaterError ||
        !look?.fps
      ) {
        throw refusal;
      }
      response = await ask(null);
      if (!response.ok) {
        throw errorOf(await readRefusal(response));
      }
    }
    let envelope: unknown;
    try {
      envelope = await response.json();
    } catch (error) {
      signal.throwIfAborted();
      throw error instanceof SyntaxError
        ? new Error(NO_ANSWER)
        : transportProblem(error);
    }
    signal.throwIfAborted();
    return readWatchAnswer(answerIn(envelope), video.durationMs);
  };

export const hasGeminiKey = async (): Promise<boolean> =>
  (await loadAiSettings()).isReady(PROVIDER);

const connectGemini: WatchDeps["connect"] = async () => {
  const { settings, isReady } = await loadAiSettings();
  if (!isReady(PROVIDER)) {
    return null;
  }
  const { baseUrl, apiKey } = await connectProvider(
    PROVIDER,
    settings.endpoints
  );
  return apiKey ? { baseUrl, apiKey } : null;
};

export const watchVideo = createVideoWatcher({
  connect: connectGemini,
  mayWatch: mayWatchLinks,
  // Loaded with the first video: most starts have nothing to watch.
  send: async (url, init) => {
    const { providerFetch } = await import("@/lib/ai-providers/provider-fetch");
    return await providerFetch(url, init);
  },
});
