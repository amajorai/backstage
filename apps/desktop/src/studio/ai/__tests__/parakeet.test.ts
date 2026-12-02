import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  downloadModelFile,
  PARAKEET_BASE_URL,
  PARAKEET_CACHE_NAME,
  PARAKEET_FILE_INFO,
  PARAKEET_FILES,
  PARAKEET_REPO,
  PARAKEET_REVISION,
  verifyModelFile,
} from "@/studio/ai/engines/parakeet";

const COMMIT_ID = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

const infoOf = (bytes: Uint8Array) => ({
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});

describe("Parakeet model pin", () => {
  test("the revision is a full commit id, never a branch or tag", () => {
    expect(PARAKEET_REVISION).toMatch(COMMIT_ID);
  });

  test("every download URL carries the pinned revision on Hugging Face", () => {
    expect(PARAKEET_BASE_URL).toBe(
      `https://huggingface.co/${PARAKEET_REPO}/resolve/${PARAKEET_REVISION}/`
    );
    expect(PARAKEET_BASE_URL).not.toContain("/main/");
  });

  test("the cache is named after the revision", () => {
    expect(PARAKEET_CACHE_NAME).toContain(PARAKEET_REVISION);
  });

  test("every file of every backend has a pinned size and hash", () => {
    for (const files of Object.values(PARAKEET_FILES)) {
      for (const name of Object.values(files)) {
        const info = PARAKEET_FILE_INFO[name];
        expect(info).toBeDefined();
        expect(info.bytes).toBeGreaterThan(0);
        expect(info.sha256).toMatch(SHA256);
      }
    }
  });
});

describe("download verification", () => {
  const bytes = new TextEncoder().encode("model bytes for the test");

  test("a file with the pinned size and hash passes", async () => {
    const result = await verifyModelFile(
      "a.onnx",
      new Blob([bytes]),
      infoOf(bytes)
    );
    expect(result).toEqual({ hashed: true });
  });

  test("a truncated file is refused", async () => {
    const cut = bytes.slice(0, bytes.length - 1);
    await expect(
      verifyModelFile("a.onnx", new Blob([cut]), infoOf(bytes))
    ).rejects.toThrow("incomplete or damaged");
  });

  test("a file of the right size with other content is refused", async () => {
    const tampered = Uint8Array.from(bytes);
    tampered[3] += 1;
    await expect(
      verifyModelFile("a.onnx", new Blob([tampered]), infoOf(bytes))
    ).rejects.toThrow("does not match the pinned model");
  });

  test("a file that is not part of the pinned model is refused", async () => {
    await expect(
      verifyModelFile("something-else.onnx", new Blob([bytes]))
    ).rejects.toThrow("not part of the pinned model");
  });

  test("an empty download is refused", async () => {
    await expect(
      verifyModelFile("a.onnx", new Blob([]), infoOf(bytes))
    ).rejects.toThrow("incomplete or damaged");
  });
});

describe("model download", () => {
  const first = new TextEncoder().encode("first part, ");
  const second = new TextEncoder().encode("second part");
  const URL_OF_FILE = "https://models.test/a.onnx";

  /** A response whose body gives the chunks, then ends or breaks off. */
  const responseOf = (chunks: Uint8Array[], breakOff?: Error): Response =>
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          for (const chunk of chunks) {
            controller.enqueue(chunk);
          }
          if (breakOff) {
            controller.error(breakOff);
          } else {
            controller.close();
          }
        },
      }),
      {
        headers: {
          "content-length": String(first.length + second.length),
        },
      }
    );

  const fetcherOf = (answer: () => Promise<Response>): typeof fetch =>
    answer as unknown as typeof fetch;

  test("the chunks arrive in order, with the bytes counted as they come", async () => {
    const seen: [number, number][] = [];
    const blob = await downloadModelFile(
      "a.onnx",
      URL_OF_FILE,
      (loaded, total) => seen.push([loaded, total]),
      fetcherOf(() => Promise.resolve(responseOf([first, second])))
    );
    expect(await blob.text()).toBe("first part, second part");
    const total = first.length + second.length;
    expect(seen.at(-1)).toEqual([total, total]);
    expect(seen.map(([loaded]) => loaded)).toEqual(
      [...seen.map(([loaded]) => loaded)].sort((a, b) => a - b)
    );
  });

  test("no connection gives a reason a person can act on", async () => {
    await expect(
      downloadModelFile(
        "a.onnx",
        URL_OF_FILE,
        () => undefined,
        fetcherOf(() => Promise.reject(new TypeError("Failed to fetch")))
      )
    ).rejects.toThrow(
      "The model file a.onnx could not be downloaded. Check the internet connection and try again."
    );
  });

  test("a connection that breaks off in the middle gives the same reason", async () => {
    await expect(
      downloadModelFile(
        "a.onnx",
        URL_OF_FILE,
        () => undefined,
        fetcherOf(() =>
          Promise.resolve(responseOf([first], new TypeError("network error")))
        )
      )
    ).rejects.toThrow("Check the internet connection");
  });

  test("an HTTP error names the status", async () => {
    await expect(
      downloadModelFile(
        "a.onnx",
        URL_OF_FILE,
        () => undefined,
        fetcherOf(() => Promise.resolve(new Response("gone", { status: 404 })))
      )
    ).rejects.toThrow("HTTP 404");
  });

  test("an error that is not a network failure is passed on unchanged", async () => {
    await expect(
      downloadModelFile(
        "a.onnx",
        URL_OF_FILE,
        () => undefined,
        fetcherOf(() => Promise.reject(new RangeError("out of memory")))
      )
    ).rejects.toThrow(RangeError);
  });
});
