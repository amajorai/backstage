import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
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
