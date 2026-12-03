import { afterEach, describe, expect, test } from "bun:test";
import type { CarouselSlideKonva } from "@/lib/gemini-text";
import { type GeminiPart, installFakeGemini } from "@/test-support/fake-gemini";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The Tauri fake only silences the logger the carousel calls log errors to.
await installFakeTauri();
const gemini = installFakeGemini();
const {
  extractJson,
  generateCarouselKonvaFull,
  generateCarouselKonvaTemplate,
  parseSlides,
} = await import("@/lib/gemini-text");

afterEach(() => {
  gemini.reset();
});

const config = {
  topic: "Coffee",
  count: 2,
  tones: ["Playful"],
  contentStyles: [],
  colorScheme: "auto",
  customInstructions: "",
} as never;

const SLIDES: CarouselSlideKonva[] = [
  { layers: [{ type: "text", name: "Title", x: 0, y: 0, text: "Hi" }] },
];

/** Answers that ask for icon searches first, then give `final`. */
const toolThen = (queries: string[], final: string) => {
  let turn = 0;
  return (): GeminiPart[] => {
    const query = queries[turn++];
    if (query !== undefined) {
      return [
        {
          functionCall: { name: "search_icons", args: { query } },
        } as unknown as GeminiPart,
      ];
    }
    return [{ text: final }];
  };
};

interface Content {
  role: string;
  parts: Record<string, unknown>[];
}
const lastContent = (index: number) =>
  (gemini.requests[index]?.body.contents as Content[]).at(-1);

describe("extractJson", () => {
  test.each([
    ["```json\n[1]\n```", "[1]"],
    ["Here:\n```\n[2]\n```\nDone", "[2]"],
    ["```JSON\r\n[3]\r\n```", "[3]"],
    ["```json [4]```", "[4]"],
    ["  [5]  ", "[5]"],
  ])("%j gives %s (CRLF and tags are regressions)", (text, json) => {
    expect(extractJson(text)).toBe(json);
  });
});

describe("parseSlides", () => {
  test("an array of slides", () => {
    expect(
      parseSlides(`\`\`\`json\n${JSON.stringify(SLIDES)}\n\`\`\``)
    ).toEqual(SLIDES);
  });

  test("no text, bad JSON or not an array throws", () => {
    expect(() => parseSlides(null)).toThrow("No JSON generated");
    expect(() => parseSlides("not json")).toThrow();
    expect(() => parseSlides('{"layers":[]}')).toThrow("not an array");
  });
});

describe("generateCarouselKonvaFull", () => {
  test("answers icon searches, then returns the slides", async () => {
    gemini.generate = toolThen(
      ["coffee"],
      `\`\`\`json\n${JSON.stringify(SLIDES)}\n\`\`\``
    );

    const slides = await generateCarouselKonvaFull("key", config, 1080, 1350);

    expect(slides).toEqual(SLIDES);
    expect(gemini.requests).toHaveLength(2);
    const system = JSON.stringify(gemini.requests[0]?.body.systemInstruction);
    expect(system).toContain('2-slide carousel about \\"Coffee\\"');
    expect(system).toContain("Canvas size: 1080x1350 pixels");
    expect(system).toContain("Tone: Playful");
    expect(system).toContain("Styling: Educational");
    const reply = lastContent(1)?.parts[0]?.functionResponse as {
      name: string;
      response: { results: { name: string; library: string }[] };
    };
    expect(reply.name).toBe("search_icons");
    expect(reply.response.results.length).toBeGreaterThan(0);
    expect(reply.response.results[0]?.name.toLowerCase()).toContain("coffee");
  });

  test("stops answering tool calls after five rounds", async () => {
    gemini.generate = toolThen(["a", "b", "c", "d", "e", "f", "g"], "[]");
    await expect(
      generateCarouselKonvaFull("key", config, 100, 100)
    ).rejects.toThrow();
    expect(gemini.requests).toHaveLength(6);
  });

  test("an answer that is not an array throws", async () => {
    gemini.generate = () => [{ text: '{"slides":[]}' }];
    await expect(
      generateCarouselKonvaFull("key", config, 100, 100)
    ).rejects.toThrow("not an array");
  });
});

describe("generateCarouselKonvaTemplate", () => {
  const canvas = {
    width: 1080,
    height: 1080,
    layers: [{ name: "Headline", type: "text", x: 40, y: 60 }],
  } as never;

  test("describes the template and returns the updates", async () => {
    gemini.generate = () => [{ text: JSON.stringify(SLIDES) }];
    expect(
      await generateCarouselKonvaTemplate("key", config, canvas, 3)
    ).toEqual(SLIDES);
    const system = JSON.stringify(gemini.requests[0]?.body.systemInstruction);
    expect(system).toContain("3-slide carousel");
    expect(system).toContain("- Headline (text): pos (40,60)");
  });

  test("an answer that is not an array throws (regression)", async () => {
    gemini.generate = () => [{ text: '{"layers":[]}' }];
    await expect(
      generateCarouselKonvaTemplate("key", config, canvas, 1)
    ).rejects.toThrow("not an array");
  });
});
