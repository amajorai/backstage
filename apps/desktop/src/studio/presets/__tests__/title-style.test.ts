import { describe, expect, test } from "bun:test";
import {
  BUILT_IN_TITLES,
  DEFAULT_TITLE_LOOK,
} from "@/studio/presets/built-in-titles";
import {
  applyTitleStyle,
  captureTitleStyle,
  describeTitleStyle,
  sanitizeTitleStyle,
  TITLE_LIMITS,
  titleFromStyle,
} from "@/studio/presets/title-style";
import { TEXT_FONT_FAMILIES, type TextItem } from "@/studio/types";

const LOWER_THIRD = BUILT_IN_TITLES.find((title) => title.id === "lower-third");

const title = (): TextItem =>
  titleFromStyle(DEFAULT_TITLE_LOOK, "t1", 2000, 4000);

describe("built-in title designs", () => {
  test("ship the four finished designs, each inside the limits", () => {
    expect(BUILT_IN_TITLES.map((entry) => entry.id)).toEqual([
      "headline",
      "lower-third",
      "subtitle-bar",
      "end-card",
    ]);
    for (const entry of BUILT_IN_TITLES) {
      // A sanitized copy equals the design: nothing out of range or missing.
      expect(sanitizeTitleStyle(entry.look)).toEqual(entry.look);
      expect(entry.look.sample.trim().length).toBeGreaterThan(0);
      expect(TEXT_FONT_FAMILIES).toContain(
        entry.look.style.fontFamily as never
      );
    }
  });

  test("the lower third has a name line over a smaller role line", () => {
    expect(LOWER_THIRD).toBeDefined();
    const look = LOWER_THIRD?.look;
    expect(look?.sample.split("\n")).toHaveLength(2);
    expect(look?.style.subline?.scale).toBeLessThan(1);
    expect(look?.style.align).toBe("left");
  });

  test("the end card tints the whole frame, the subtitle bar has a box", () => {
    const endCard = BUILT_IN_TITLES.find((entry) => entry.id === "end-card");
    const bar = BUILT_IN_TITLES.find((entry) => entry.id === "subtitle-bar");
    expect(endCard?.look.style.backdrop).not.toBeNull();
    expect(bar?.look.style.background).not.toBeNull();
    expect(bar?.look.y).toBeGreaterThan(0.7);
  });
});

describe("title style presets", () => {
  test("a damaged stored look reads as defaults inside the limits", () => {
    const look = sanitizeTitleStyle({
      sample: 42,
      style: {
        fontFamily: "",
        fontSize: 9,
        fontWeight: -3,
        color: "red",
        align: "sideways",
        background: { color: "#123456", opacity: 4, padding: -1, radius: 2 },
        subline: { scale: 0.01, color: "#00ff00", fontWeight: 950 },
        accentColor: "nope",
        backdrop: "dark",
      },
      x: 3,
      y: -1,
      scale: 99,
      animationIn: { type: "wiggle", durationMs: 100 },
      animationOut: { type: "fade", durationMs: 1_000_000 },
    });
    expect(look).not.toBeNull();
    if (!look) {
      return;
    }
    expect(look.style.fontSize).toBe(TITLE_LIMITS.fontSize.max);
    expect(look.style.fontWeight).toBe(TITLE_LIMITS.fontWeight.min);
    expect(look.style.align).toBe("center");
    expect(look.style.background).toEqual({
      color: "#123456",
      opacity: 1,
      padding: 0,
      radius: 1,
    });
    expect(look.style.subline).toEqual({
      scale: TITLE_LIMITS.sublineScale.min,
      color: "#00ff00",
      fontWeight: 900,
    });
    expect(look.style.accentColor).toBeNull();
    expect(look.style.backdrop).toBeNull();
    expect(look.x).toBe(1);
    expect(look.y).toBe(0);
    expect(look.animationIn).toBeNull();
    expect(look.animationOut).toEqual({
      type: "fade",
      durationMs: TITLE_LIMITS.animationMs.max,
    });
    expect(sanitizeTitleStyle("not a look")).toBeNull();
    expect(sanitizeTitleStyle(null)).toBeNull();
  });

  test("capture then apply gives back the same title, words and timing kept", () => {
    const original = title();
    const look = captureTitleStyle(original);
    const other = titleFromStyle(BUILT_IN_TITLES[2].look, "t2", 9000, 1500);
    const restyled = applyTitleStyle(
      { ...other, text: { ...other.text, content: "Keep these words" } },
      look
    );
    expect(restyled.id).toBe("t2");
    expect(restyled.start).toBe(9000);
    expect(restyled.durationMs).toBe(1500);
    expect(restyled.text.content).toBe("Keep these words");
    expect({ ...restyled.text, content: "" }).toEqual({
      ...original.text,
      content: "",
    });
    expect(restyled.transform?.x).toBe(original.transform?.x);
    expect(restyled.transform?.y).toBe(original.transform?.y);
    expect(restyled.animationIn).toEqual(original.animationIn);
    expect(restyled.animationOut).toEqual(original.animationOut);
  });

  test("a look without animations removes the title's old ones", () => {
    const animated = title();
    const still = {
      ...captureTitleStyle(animated),
      animationIn: null,
      animationOut: null,
    };
    const restyled = applyTitleStyle(
      {
        ...animated,
        animationIn: { type: "pop", durationMs: 300 },
        animationOut: { type: "fade", durationMs: 300 },
      },
      still
    );
    expect(restyled.animationIn).toBeUndefined();
    expect(restyled.animationOut).toBeUndefined();
  });

  test("a saved look survives a JSON round trip unchanged", () => {
    for (const entry of BUILT_IN_TITLES) {
      const stored = JSON.parse(JSON.stringify(entry.look));
      expect(sanitizeTitleStyle(stored)).toEqual(entry.look);
    }
  });

  test("a new title from a look shows the look's sample text", () => {
    const item = titleFromStyle(DEFAULT_TITLE_LOOK, "n", 100, 4000);
    expect(item.type).toBe("text");
    expect(item.text.content).toBe(DEFAULT_TITLE_LOOK.sample);
    expect(item.start).toBe(100);
    expect(item.durationMs).toBe(4000);
  });

  test("the description names the font and the alignment", () => {
    const words = describeTitleStyle(DEFAULT_TITLE_LOOK);
    expect(words).toContain(DEFAULT_TITLE_LOOK.style.fontFamily);
    expect(words).toContain("centred");
  });
});
