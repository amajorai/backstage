import { afterEach, describe, expect, test } from "bun:test";
import { embedText, generateImageEmbedding } from "@/lib/gemini-embedding";
import { installFakeGemini } from "@/test-support/fake-gemini";

const gemini = installFakeGemini();

afterEach(() => {
  gemini.reset();
});

describe("generateImageEmbedding", () => {
  test("describes the picture, then embeds the description", async () => {
    gemini.generate = () => [{ text: "  A red bicycle on a beach.  " }];
    gemini.embed = () => [0.5, -0.25];

    const vector = await generateImageEmbedding(
      "key",
      "data:image/jpeg;base64,PIC"
    );

    expect(vector).toEqual([0.5, -0.25]);
    const [describeRequest, embed] = gemini.requests;
    expect(describeRequest?.model).toBe("gemini-flash-lite-latest");
    const parts = (describeRequest?.body.contents as { parts: unknown[] }[])[0]?.parts;
    expect(parts?.[0]).toEqual({
      inlineData: { data: "PIC", mimeType: "image/jpeg" },
    });
    expect(embed?.model).toBe("text-embedding-004");
    expect(embed?.method).toBe("embedContent");
    expect(JSON.stringify(embed?.body)).toContain("A red bicycle on a beach.");
    expect(JSON.stringify(embed?.body)).not.toContain("  A red");
  });

  test("a failed description stops before the embedding", async () => {
    gemini.failWith = 500;
    await expect(
      generateImageEmbedding("key", "data:image/png;base64,PIC")
    ).rejects.toThrow();
    expect(gemini.requests.map((r) => r.method)).toEqual(["generateContent"]);
  });
});

describe("embedText", () => {
  test("embeds the query with the 768 dimension model", async () => {
    gemini.embed = () => [1, 2, 3];
    expect(await embedText("key", "sunset")).toEqual([1, 2, 3]);
    expect(gemini.requests[0]).toMatchObject({
      model: "text-embedding-004",
      method: "embedContent",
    });
  });
});
