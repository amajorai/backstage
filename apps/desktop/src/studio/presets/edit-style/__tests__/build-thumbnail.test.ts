import { describe, expect, test } from "bun:test";
import {
  THUMBNAIL,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { buildThumbnail } from "@/studio/presets/edit-style/build-thumbnail";
import { takePart } from "@/studio/presets/edit-style/mix";
import { refineStyle } from "@/studio/presets/edit-style/refine";
import { sanitizeEditStyle } from "@/studio/presets/edit-style/sanitize";
import {
  exportEditStyle,
  importEditStyle,
} from "@/studio/presets/edit-style/share";

const { text, colour } = THUMBNAIL;
if (!text) {
  throw new Error("the sample has no words");
}
const { share: _share, ...look } = text;

describe("buildThumbnail", () => {
  test("says what most thumbnails show, and in which videos", () => {
    const part = buildThumbnail([
      videoOf("a", { thumbnail: {} }),
      videoOf("b", { thumbnail: { text: { ...text, words: 5 } } }),
      videoOf("c", { thumbnail: { text: { ...text, words: 4 } } }),
      videoOf("d"),
    ]);
    expect(part?.on).toBe(true);
    expect(part?.value.text).toEqual({ ...look, words: 4 });
    expect(part?.value.subject).toEqual(THUMBNAIL.subject ?? null);
    expect(part?.evidence.map(({ referenceId }) => referenceId)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(part?.evidence[0].text).toContain("3 words at the top left");
  });

  test("has no words when most thumbnails have none", () => {
    const part = buildThumbnail([
      videoOf("a", { thumbnail: { text: null } }),
      videoOf("b", { thumbnail: { text: null } }),
      videoOf("c", { thumbnail: {} }),
    ]);
    expect(part?.value.text).toBeNull();
    expect(part?.evidence[0].text).toContain("No words");
  });

  test("asks only the pictures that were looked at for a subject", () => {
    const part = buildThumbnail([
      videoOf("a", { thumbnail: { subject: undefined } }),
      videoOf("b", { thumbnail: { subject: undefined } }),
      videoOf("c", { thumbnail: {} }),
    ]);
    expect(part?.value.subject).toEqual(THUMBNAIL.subject ?? null);
  });

  test("takes one whole palette, the one most like the others", () => {
    const withPalette = (id: string, palette: string[]) =>
      videoOf(id, { thumbnail: { colour: { ...colour, palette } } });
    const part = buildThumbnail([
      withPalette("a", ["#00ff00"]),
      withPalette("b", ["#101828", "#ffd600"]),
      withPalette("c", ["#121a2a", "#ffd400"]),
    ]);
    expect(part?.value.colour.palette).toContain("#ffd400");
    expect(part?.value.colour.palette).toHaveLength(2);
  });

  test("leaves guesses out", () => {
    expect(
      buildThumbnail([videoOf("a", { thumbnail: {}, confidence: 0.2 })])
    ).toBeNull();
    expect(buildThumbnail([videoOf("a")])).toBeNull();
  });
});

describe("the thumbnail part of a style", () => {
  const style = buildEditStyle("liked", [videoOf("a", { thumbnail: {} })]);

  test("can be all there is, of videos nobody read yet", () => {
    const { measurement: _none, ...video } = videoOf("a", { thumbnail: {} });
    const only = buildEditStyle("liked", [{ ...video, status: "waiting" }]);
    expect(only.pace).toBeNull();
    expect(only.thumbnail?.value).toEqual(style.thumbnail?.value);
  });

  test("is missing without thumbnails", () => {
    expect("thumbnail" in buildEditStyle("liked", [videoOf("a")])).toBe(false);
  });

  test("comes back the same from storage and from a file", () => {
    expect(sanitizeEditStyle(JSON.parse(JSON.stringify(style)))).toEqual(style);
    const back = importEditStyle(exportEditStyle({ name: "A", value: style }));
    expect(back.value.thumbnail?.value).toEqual(style.thumbnail?.value);
    expect(back.value.thumbnail?.evidence).toEqual([]);
  });

  test("keeps its numbers inside their limits", () => {
    const clean = sanitizeEditStyle({
      thumbnail: {
        value: {
          colour: { brightness: 9, palette: ["red", "#ABCDEF"] },
          text: { size: 40, words: 0, textColor: "url(x)" },
          subject: "here",
        },
      },
    });
    const value = clean?.thumbnail?.value;
    expect(value?.colour.brightness).toBe(1);
    expect(value?.colour.palette).toHaveLength(1);
    expect(value?.text?.size).toBe(0.6);
    expect(value?.text?.words).toBe(1);
    expect(value?.text?.textColor).toBe("#ffffff");
    expect(value?.subject).toBeNull();
    expect(sanitizeEditStyle({ thumbnail: { value: {} } })).toBeNull();
  });

  test("is taken from another style and refined like the others", () => {
    const plain = buildEditStyle("plain", [videoOf("b")]);
    const mixed = takePart(plain, "thumbnail", style);
    expect(mixed.thumbnail?.value).toEqual(style.thumbnail?.value);
    expect(mixed.thumbnail?.changed).toBe(true);
    const fresh = buildEditStyle("liked", [
      videoOf("a", { thumbnail: { text: null } }),
    ]);
    const kept = refineStyle(mixed, fresh, { replaceChanged: false });
    expect(kept.kept).toEqual(["thumbnail"]);
    const replaced = refineStyle(mixed, fresh, { replaceChanged: true });
    expect(replaced.updated).toContain("thumbnail");
    expect(replaced.style.thumbnail?.value.text).toBeNull();
  });
});
