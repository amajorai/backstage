import { describe, expect, test } from "bun:test";
import { THUMBNAIL } from "@/studio/presets/edit-style/__tests__/samples";
import { thumbnailPrompt } from "@/studio/presets/edit-style/thumbnail-prompt";

const rule = {
  colour: THUMBNAIL.colour,
  text: THUMBNAIL.text,
  subject: THUMBNAIL.subject ?? null,
};

describe("thumbnailPrompt", () => {
  test("says the light, the words and the subject", () => {
    expect(thumbnailPrompt(rule)).toBe(
      [
        "Make it a video thumbnail in this style.",
        "Use strong contrast, warm tones.",
        "Main colours: #101828, #ffd600.",
        "If there is text, keep it to about 3 words at the top left: huge, bold, all capitals, coloured #ffd600, with a #000000 outline.",
        "Put the main person or object on the right, large and close to the camera.",
      ].join(" ")
    );
  });

  test("asks for no text when the style has none", () => {
    const words = thumbnailPrompt({
      colour: {
        brightness: 0.8,
        contrast: 0.2,
        saturation: 0.1,
        warmth: -0.3,
        palette: [],
      },
      text: null,
      subject: null,
    });
    expect(words).toBe(
      [
        "Make it a video thumbnail in this style.",
        "Use a bright picture, soft contrast, muted colours, cool tones.",
        "Put no text in the picture unless the request asks for it.",
      ].join(" ")
    );
  });
});
