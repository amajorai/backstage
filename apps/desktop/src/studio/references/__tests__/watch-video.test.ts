import { describe, expect, test } from "bun:test";
import { geminiAnswer, VIDEO_A } from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

await installFakeTauri();
const { createVideoWatcher, WatchLaterError } = await import(
  "@/studio/references/links/watch-video"
);

type WatchDeps = import("@/studio/references/links/watch-video").WatchDeps;

const KEY = "made-up-key";
const MINUTE_MS = 60_000;
const SHORT = { videoId: VIDEO_A, durationMs: MINUTE_MS };

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: {
    contents: {
      parts: {
        fileData?: { fileUri: string };
        videoMetadata?: Record<string, unknown>;
      }[];
    }[];
  };
}

const answered = (text: unknown = geminiAnswer()): Response =>
  Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: JSON.stringify(text) }] },
      },
    ],
  });

const refused = (status: number, error: Record<string, unknown> = {}) =>
  Response.json({ error: { message: `no ${KEY}`, ...error } }, { status });

/** A watcher that gets the given answers, one for each request. */
const watcherWith = (
  answers: (Response | Error | { code: string })[],
  changes: Partial<WatchDeps> = {}
) => {
  const sent: Sent[] = [];
  const watch = createVideoWatcher({
    connect: () =>
      Promise.resolve({ baseUrl: "https://gemini.test/v1beta", apiKey: KEY }),
    mayWatch: () => true,
    send: (url, { headers, body }) => {
      sent.push({
        url,
        headers: headers as Record<string, string>,
        body: JSON.parse(String(body)),
      });
      const answer = answers.shift();
      return answer instanceof Response
        ? Promise.resolve(answer)
        : Promise.reject(answer);
    },
    ...changes,
  });
  return {
    sent,
    watch: (video: { videoId: string; durationMs?: number } = SHORT) =>
      watch(video, new AbortController().signal),
  };
};

const lookOf = ({ body }: Sent) => body.contents[0].parts[0].videoMetadata;

describe("watching a video", () => {
  test("sends the link and the questions, the key only as a header", async () => {
    const { sent, watch } = watcherWith([answered()]);
    const found = await watch();
    expect(found.pace?.value.cutsPerMinute).toBe(11);
    expect(sent).toHaveLength(1);
    const [{ url, headers, body }] = sent;
    expect(body.contents[0].parts[0].fileData?.fileUri).toBe(
      `https://www.youtube.com/watch?v=${VIDEO_A}`
    );
    expect(headers["x-goog-api-key"]).toBe(KEY);
    expect(url).not.toContain(KEY);
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  test("sends nothing without the user's agreement or a key", async () => {
    const notAgreed = watcherWith([answered()], { mayWatch: () => false });
    await expect(notAgreed.watch()).rejects.toMatchObject({ reason: "choice" });
    expect(notAgreed.sent).toEqual([]);

    const noKey = watcherWith([answered()], {
      connect: () => Promise.resolve(null),
    });
    await expect(noKey.watch()).rejects.toMatchObject({ reason: "key" });
    expect(noKey.sent).toEqual([]);
  });

  test("looks closer at short videos, and only at the start of long ones", async () => {
    const close = watcherWith([answered()]);
    await close.watch();
    expect(lookOf(close.sent[0])).toEqual({ fps: 5 });

    const long = watcherWith([
      answered({ ...geminiAnswer(), videoLength: "15:00", cuts: null }),
    ]);
    await long.watch({ videoId: VIDEO_A, durationMs: 60 * MINUTE_MS });
    expect(lookOf(long.sent[0])).toEqual({
      startOffset: "0s",
      endOffset: "900s",
    });
  });

  test("asks once more in the plain way when a closer look is refused", async () => {
    const { sent, watch } = watcherWith([refused(400), answered()]);
    await watch();
    expect(sent).toHaveLength(2);
    expect(lookOf(sent[1])).toBeUndefined();
  });

  test("never asks for a whole long video instead", async () => {
    const { sent, watch } = watcherWith([refused(400), answered()]);
    await expect(
      watch({ videoId: VIDEO_A, durationMs: 60 * MINUTE_MS })
    ).rejects.toThrow("could not open");
    expect(sent).toHaveLength(1);
  });
});

describe("when Google says no", () => {
  const laterFor = async (
    answer: Response | Error | { code: string }
  ): Promise<unknown> => {
    const error = await watcherWith([answer])
      .watch()
      .catch((cause) => cause);
    if (!(error instanceof WatchLaterError) || error.message.includes(KEY)) {
      throw new Error("It should wait, and not show the key.");
    }
    return error;
  };

  test("limits wait as long as Google asks", async () => {
    expect(
      await laterFor(refused(429, { details: [{ retryDelay: "90s" }] }))
    ).toMatchObject({ reason: "minute", waitMs: 90_000 });
    expect(
      await laterFor(
        refused(429, {
          details: [
            {
              violations: [
                { quotaId: "GenerateRequestsPerDayPerProjectPerModel" },
              ],
            },
          ],
        })
      )
    ).toMatchObject({ reason: "day" });
  });

  test("a refused key, a busy server and no internet wait too", async () => {
    expect(
      await laterFor(refused(400, { details: [{ reason: "API_KEY_INVALID" }] }))
    ).toMatchObject({ reason: "key" });
    expect(await laterFor(refused(503))).toMatchObject({ reason: "busy" });
    expect(await laterFor({ code: "offline" })).toMatchObject({
      reason: "offline",
    });
  });

  test("a video it cannot watch fails in plain words", async () => {
    const problems: [(Response | { code: string })[], string][] = [
      [[refused(403)], "could not open"],
      [[refused(404)], "not allowed"],
      [[{ code: "timeout" }], "too long"],
      [[answered({ ...geminiAnswer(), watched: false })], "could not see"],
      [
        [Response.json({ promptFeedback: { blockReason: "OTHER" } })],
        "refused",
      ],
      [
        [Response.json({ candidates: [{ finishReason: "MAX_TOKENS" }] })],
        "cut off",
      ],
    ];
    for (const [answers, words] of problems) {
      const error = await watcherWith(answers)
        .watch()
        .catch((cause) => cause);
      expect(error).not.toBeInstanceOf(WatchLaterError);
      expect(error.message).toContain(words);
      expect(error.message).not.toContain(KEY);
    }
  });
});
