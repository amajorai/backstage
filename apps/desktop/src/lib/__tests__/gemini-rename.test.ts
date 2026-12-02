import { afterEach, describe, expect, test } from "bun:test";
import { generateThumbnailName, unquoteTitle } from "@/lib/gemini-rename";
import { installFakeGemini } from "@/test-support/fake-gemini";

const gemini = installFakeGemini();

afterEach(() => {
  gemini.reset();
});

describe("unquoteTitle", () => {
  test.each([
    ['"Cats on a Plane"', "Cats on a Plane"],
    ["'Cats on a Plane'", "Cats on a Plane"],
    ["“Cats on a Plane”", "Cats on a Plane"],
    ["‘Cats’", "Cats"],
    ['  " Spaced "  ', "Spaced"],
    ["No quotes", "No quotes"],
    ['"', '"'],
  ])("%s becomes %s", (raw, title) => {
    expect(unquoteTitle(raw)).toBe(title);
  });

  test("an apostrophe at one end stays (regression)", () => {
    expect(unquoteTitle("'Til Dawn: A Night Drive")).toBe(
      "'Til Dawn: A Night Drive"
    );
    expect(unquoteTitle("Best of The Beatles'")).toBe("Best of The Beatles'");
    expect(unquoteTitle("\"Quoted\" and more")).toBe("\"Quoted\" and more");
  });
});

describe("generateThumbnailName", () => {
  test("sends the picture with its type and returns the cleaned title", async () => {
    gemini.generate = () => [{ text: '  "Sunset Over Tokyo"\n' }];

    const name = await generateThumbnailName(
      "key",
      "data:image/png;base64,AAAA"
    );

    expect(name).toBe("Sunset Over Tokyo");
    const [request] = gemini.requests;
    expect(request?.model).toBe("gemini-flash-lite-latest");
    expect(request?.method).toBe("generateContent");
    const parts = (
      request?.body.contents as { parts: Record<string, unknown>[] }[]
    )[0]?.parts;
    expect(parts?.[0]).toEqual({
      inlineData: { data: "AAAA", mimeType: "image/png" },
    });
    expect(String(parts?.[1]?.text)).toContain("Max 60 characters");
  });

  test("a data URL without a type is sent as WebP", async () => {
    await generateThumbnailName("key", "data:;base64,BBBB");
    const parts = (
      gemini.requests[0]?.body.contents as { parts: Record<string, unknown>[] }[]
    )[0]?.parts;
    expect(parts?.[0]).toEqual({
      inlineData: { data: "BBBB", mimeType: "image/webp" },
    });
  });

  test("an API failure rejects", async () => {
    gemini.failWith = 429;
    await expect(
      generateThumbnailName("key", "data:image/png;base64,AAAA")
    ).rejects.toThrow();
  });
});
